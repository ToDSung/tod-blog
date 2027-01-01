pub(crate) fn new_id() -> String {
    format!("{:032x}", rand::random::<u128>())
}
