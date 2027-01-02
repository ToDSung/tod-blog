use std::collections::{BTreeSet, HashSet};
use std::fmt;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use super::apply::{MissingLoras, reject_missing};
use super::menu::{DrawScope, DrawSettings, LoraMenu, LoraMenuContent, LoraMenuItem};
use super::ranges::{NumberOutOfRange, check_ranges};
use crate::store::{atomic_file, new_id};

const FILE_VERSION: u32 = 1;
const ORDER_FILE_NAME: &str = "order.json";

/// The id of a menu is the name of its file, so the file does not repeat it.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MenuFile {
    version: u32,
    name: String,
    draw: DrawSettings,
    items: Vec<LoraMenuItem>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OrderFile {
    version: u32,
    menu_ids: Vec<String>,
}

#[derive(Deserialize)]
struct FileVersion {
    version: u32,
}

/// A menu file that the server leaves alone until the user repairs it and restarts the server.
#[derive(Debug, Clone, PartialEq)]
pub struct UnreadableMenu {
    pub id: String,
    pub reason: String,
}

enum StoredMenu {
    Readable(LoraMenu),
    Unreadable(UnreadableMenu),
}

impl StoredMenu {
    fn id(&self) -> &str {
        match self {
            StoredMenu::Readable(menu) => &menu.id,
            StoredMenu::Unreadable(menu) => &menu.id,
        }
    }
}

/// The UI shows these texts, so the cause and the full path of a failure go only to the log.
#[derive(Debug)]
pub enum MenuError {
    NotFound { id: String },
    BlankName,
    ListChanged,
    OrderFileUnreadable { reason: String },
    MissingLoras(MissingLoras),
    OutOfRange(NumberOutOfRange),
    NotSaved { name: String },
    NotDeleted { name: String },
    OrderNotSaved,
}

impl fmt::Display for MenuError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            MenuError::NotFound { .. } => write!(f, "找不到這份選單。"),
            MenuError::BlankName => write!(f, "名稱不能是空白。"),
            MenuError::ListChanged => write!(f, "選單清單已經改變，請再排序一次。"),
            MenuError::OrderFileUnreadable { reason } => write!(
                f,
                "選單的順序檔 {ORDER_FILE_NAME} 無法使用：{reason}。修好檔案並重新啟動 server 後，才能新增、複製或排序選單。"
            ),
            MenuError::MissingLoras(missing) => write!(f, "{missing}"),
            MenuError::OutOfRange(number) => write!(f, "{number}"),
            MenuError::NotSaved { name } => {
                write!(f, "無法儲存選單「{name}」，原因寫在 server 的紀錄。")
            }
            MenuError::NotDeleted { name } => {
                write!(f, "無法刪除選單「{name}」，原因寫在 server 的紀錄。")
            }
            MenuError::OrderNotSaved => {
                write!(f, "無法儲存選單的順序，原因寫在 server 的紀錄。")
            }
        }
    }
}

impl std::error::Error for MenuError {}

/// The LoRA menus in `<data_dir>/lora-menus/`, one file each, and their order.
pub struct MenuStore {
    menus_dir: PathBuf,
    menus: Vec<StoredMenu>,
    order_problem: Option<String>,
}

impl MenuStore {
    /// Fails only when the folder itself is unusable.
    pub fn open(data_dir: &Path) -> io::Result<Self> {
        let menus_dir = data_dir.join("lora-menus");
        fs::create_dir_all(&menus_dir)?;

        let (order, order_problem) = match read_order(&menus_dir.join(ORDER_FILE_NAME)) {
            Ok(order) => (order, None),
            Err(reason) => (Vec::new(), Some(reason)),
        };
        let mut menus = Vec::new();
        for entry in fs::read_dir(&menus_dir)? {
            let path = entry?.path();
            let is_json = path
                .extension()
                .is_some_and(|extension| extension.eq_ignore_ascii_case("json"));
            let is_order = path
                .file_name()
                .is_some_and(|name| name.eq_ignore_ascii_case(ORDER_FILE_NAME));
            if is_json && !is_order {
                menus.push(read_menu(&path));
            }
        }
        menus.sort_by_key(|menu| {
            let position = order.iter().position(|id| id == menu.id());
            (position.unwrap_or(usize::MAX), menu.id().to_string())
        });

        Ok(Self {
            menus_dir,
            menus,
            order_problem,
        })
    }

    /// In the order in which they apply.
    pub fn menus(&self) -> impl Iterator<Item = &LoraMenu> {
        self.menus.iter().filter_map(|menu| match menu {
            StoredMenu::Readable(menu) => Some(menu),
            StoredMenu::Unreadable(_) => None,
        })
    }

    pub fn unreadable_menus(&self) -> impl Iterator<Item = &UnreadableMenu> {
        self.menus.iter().filter_map(|menu| match menu {
            StoredMenu::Readable(_) => None,
            StoredMenu::Unreadable(menu) => Some(menu),
        })
    }

    /// Why the saved order is unreadable. The order cannot change until the file is repaired.
    pub fn order_problem(&self) -> Option<&str> {
        self.order_problem.as_deref()
    }

    /// Returns the id of the new menu.
    pub fn create(&mut self) -> Result<String, MenuError> {
        let menu = LoraMenu {
            id: new_id(),
            name: "新選單".to_string(),
            draw: DrawSettings {
                count: 0,
                min_multiplier: 1.0,
                max_multiplier: 1.0,
                scope: DrawScope::Own,
            },
            items: Vec::new(),
        };
        self.insert(self.menus.len(), menu)
    }

    /// Puts the copy after the original and returns its id.
    pub fn duplicate(&mut self, id: &str) -> Result<String, MenuError> {
        let (position, original) = self.find(id)?;
        let copy = LoraMenu {
            id: new_id(),
            name: format!("{} 複本", original.name),
            ..original.clone()
        };
        self.insert(position + 1, copy)
    }

    pub fn rename(&mut self, id: &str, name: &str) -> Result<(), MenuError> {
        let name = name.trim();
        if name.is_empty() {
            return Err(MenuError::BlankName);
        }
        let (position, menu) = self.find(id)?;
        let renamed = LoraMenu {
            name: name.to_string(),
            ..menu.clone()
        };
        self.replace(position, renamed)
    }

    /// Refuses LoRAs without a file, except those that the menu already had, and numbers out of
    /// range.
    pub fn save_content(
        &mut self,
        id: &str,
        content: LoraMenuContent,
        existing: &BTreeSet<String>,
    ) -> Result<(), MenuError> {
        let (position, menu) = self.find(id)?;
        let is_new = |lora: &str| menu.items.iter().all(|item| item.lora != lora);
        let new_items = content.items.iter().filter(|item| is_new(&item.lora));
        reject_missing(new_items, existing).map_err(MenuError::MissingLoras)?;
        check_ranges(&content.draw, &content.items).map_err(MenuError::OutOfRange)?;

        let saved = LoraMenu {
            id: menu.id.clone(),
            name: menu.name.clone(),
            draw: content.draw,
            items: content.items,
        };
        self.replace(position, saved)
    }

    /// Takes the id of every readable menu, in the new order. Unreadable menus keep their place.
    pub fn reorder(&mut self, ids: &[String]) -> Result<(), MenuError> {
        let current: HashSet<&str> = self.menus().map(|menu| menu.id.as_str()).collect();
        let requested: HashSet<&str> = ids.iter().map(String::as_str).collect();
        if ids.len() != current.len() || requested != current {
            return Err(MenuError::ListChanged);
        }

        let mut next_ids = ids.iter();
        let mut order = Vec::new();
        for menu in &self.menus {
            let id = match menu {
                StoredMenu::Readable(_) => next_ids.next().ok_or(MenuError::ListChanged)?,
                StoredMenu::Unreadable(menu) => &menu.id,
            };
            order.push(id.clone());
        }
        self.write_order(&order)?;
        self.menus
            .sort_by_key(|menu| order.iter().position(|id| id == menu.id()));
        Ok(())
    }

    /// Leaves the id in the order file, because an id without a menu file is ignored.
    pub fn delete(&mut self, id: &str) -> Result<(), MenuError> {
        let (position, menu) = self.find(id)?;
        let path = self.menu_path(id);
        fs::remove_file(&path).map_err(|error| {
            tracing::error!("cannot delete {}: {error}", path.display());
            MenuError::NotDeleted {
                name: menu.name.clone(),
            }
        })?;
        self.menus.remove(position);
        Ok(())
    }

    /// The position counts the unreadable menus too.
    fn find(&self, id: &str) -> Result<(usize, &LoraMenu), MenuError> {
        for (position, stored) in self.menus.iter().enumerate() {
            if let StoredMenu::Readable(menu) = stored
                && menu.id == id
            {
                return Ok((position, menu));
            }
        }
        Err(MenuError::NotFound { id: id.to_string() })
    }

    /// Writes the order first, because an interruption then leaves only an id that is ignored.
    fn insert(&mut self, position: usize, menu: LoraMenu) -> Result<String, MenuError> {
        let id = menu.id.clone();
        let mut order: Vec<String> = self.menus.iter().map(|menu| menu.id().into()).collect();
        order.insert(position, id.clone());
        self.write_order(&order)?;
        self.write_menu(&menu)?;
        self.menus.insert(position, StoredMenu::Readable(menu));
        Ok(id)
    }

    fn replace(&mut self, position: usize, menu: LoraMenu) -> Result<(), MenuError> {
        self.write_menu(&menu)?;
        self.menus[position] = StoredMenu::Readable(menu);
        Ok(())
    }

    fn menu_path(&self, id: &str) -> PathBuf {
        self.menus_dir.join(format!("{id}.json"))
    }

    fn write_menu(&self, menu: &LoraMenu) -> Result<(), MenuError> {
        let file = MenuFile {
            version: FILE_VERSION,
            name: menu.name.clone(),
            draw: menu.draw.clone(),
            items: menu.items.clone(),
        };
        write_json(&self.menu_path(&menu.id), &file).map_err(|error| {
            tracing::error!("{error}");
            MenuError::NotSaved {
                name: menu.name.clone(),
            }
        })
    }

    fn write_order(&self, menu_ids: &[String]) -> Result<(), MenuError> {
        if let Some(reason) = &self.order_problem {
            return Err(MenuError::OrderFileUnreadable {
                reason: reason.clone(),
            });
        }
        let file = OrderFile {
            version: FILE_VERSION,
            menu_ids: menu_ids.to_vec(),
        };
        write_json(&self.menus_dir.join(ORDER_FILE_NAME), &file).map_err(|error| {
            tracing::error!("{error}");
            MenuError::OrderNotSaved
        })
    }
}

fn write_json(path: &Path, value: &impl Serialize) -> io::Result<()> {
    atomic_file::write(path, &serde_json::to_vec_pretty(value)?)
}

fn read_order(path: &Path) -> Result<Vec<String>, String> {
    if matches!(path.try_exists(), Ok(false)) {
        return Ok(Vec::new());
    }
    read_json::<OrderFile>(path).map(|file| file.menu_ids)
}

fn read_menu(path: &Path) -> StoredMenu {
    let id = path
        .file_stem()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned();
    match read_json::<MenuFile>(path) {
        Ok(file) => StoredMenu::Readable(LoraMenu {
            id,
            name: file.name,
            draw: file.draw,
            items: file.items,
        }),
        Err(reason) => StoredMenu::Unreadable(UnreadableMenu { id, reason }),
    }
}

/// Fails with a reason that the UI can show.
fn read_json<T: DeserializeOwned>(path: &Path) -> Result<T, String> {
    let json = fs::read(path).map_err(|error| {
        tracing::error!("cannot read {}: {error}", path.display());
        "檔案無法讀取".to_string()
    })?;
    let invalid = |error: serde_json::Error| {
        tracing::error!("invalid file {}: {error}", path.display());
        format!("第 {} 行的內容不正確", error.line())
    };
    let FileVersion { version } = serde_json::from_slice(&json).map_err(invalid)?;
    if version != FILE_VERSION {
        return Err(format!("不支援版本 {version}"));
    }
    serde_json::from_slice(&json).map_err(invalid)
}
