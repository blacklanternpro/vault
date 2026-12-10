import { useVault } from './useVault'

/*
 * STUB (Track A replaces it): the directory's pane, its ground and the
 * `+ new folder` ghost with its field. While the board is open the pane is
 * tucked, and its ground (a button under everything live) opens it.
 */
export function Directory() {
  const { ui, run, send } = useVault()
  const naming = ui.edit?.kind === 'new' && ui.edit.parent === null
  return (
    <section className="dir" data-testid="dir" aria-label="Directory">
      {naming ? (
        <input
          className="live"
          data-testid="field"
          aria-label="New folder name"
          autoFocus
          onKeyDown={(e) => {
            if (e.key === 'Enter') run('new-folder', { text: e.currentTarget.value })
            if (e.key === 'Escape') send({ type: 'edit', edit: null })
          }}
        />
      ) : (
        <button type="button" className="live" data-testid="new-folder" onClick={() => run('new-folder')}>
          + new folder
        </button>
      )}
      <button type="button" className="ground" aria-label="open the directory" onClick={() => send({ type: 'face', face: 'tree' })} />
    </section>
  )
}
