import { useVault } from './useVault'

/** STUB (Track C replaces it): the move picker, present while a row is being moved. */
export function Picker() {
  const { ui } = useVault()
  if (ui.picker == null) return null
  return <div className="picker" data-testid="picker" role="dialog" aria-label="Move to" />
}
