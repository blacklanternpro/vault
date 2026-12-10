import { useVault } from './useVault'

/** STUB (Track C replaces it): the right-click menu or the keys sheet, present while one is up. */
export function Menu() {
  const { ui } = useVault()
  if (!ui.menu) return null
  return <div className="menu" data-testid="menu" role="menu" aria-label={ui.menu.all ? 'man vault' : 'Actions'} />
}
