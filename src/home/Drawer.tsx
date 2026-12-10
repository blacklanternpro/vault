import { useVault } from './useVault'

/** STUB (Track D replaces it): the task card, present while one is open. */
export function Drawer() {
  const { ui } = useVault()
  if (ui.open == null) return null
  return <aside className="drawer" data-testid="drawer" aria-label="Task card" />
}
