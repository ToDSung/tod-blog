import { reportFailure } from '@/lib/feedback';
import { useMenus } from '@/state/useMenus';

export const useMenuOrder = () => {
  const { menus, reorder, reordering } = useMenus();

  return {
    reordering,
    /** Moves a menu past another one. The menus in between keep their order. */
    movePast: (menuId: string, otherId: string, onMoved: () => void) => {
      const ids = menus.map(({ id }) => id);
      const isMovingDown = ids.indexOf(menuId) < ids.indexOf(otherId);
      const next = ids.filter(id => id !== menuId);
      next.splice(next.indexOf(otherId) + (isMovingDown ? 1 : 0), 0, menuId);
      reportFailure(reorder(next).then(onMoved));
    },
  };
};
