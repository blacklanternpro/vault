import { pathOf } from '../model/shell'
import { useVault } from './useVault'

/*
 * STUB (Track C replaces it): the prompt line. It shows where you are, what
 * was last said (or the delete confirm while it is up) with its `undo`, and
 * runs a typed line on Enter.
 */
export function Prompt() {
  const { doc, ui, exec, send } = useVault()
  const said = ui.confirm ? `this takes ${ui.confirm.count} things with it. sure?` : ui.say?.text
  return (
    <footer className="prompt">
      <span data-testid="prompt-path">{pathOf(doc, ui.cwd)} $</span>
      <input
        data-testid="prompt-input"
        aria-label="Command"
        value={ui.line}
        ref={(el) => {
          if (el && ui.zone === 'prompt' && document.activeElement !== el) el.focus()
        }}
        onFocus={() => send({ type: 'zone', zone: 'prompt' })}
        onBlur={() => send({ type: 'zone', zone: ui.open != null ? 'drawer' : ui.face })}
        onChange={(e) => send({ type: 'line', text: e.currentTarget.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && ui.line.trim()) {
            exec(ui.line)
            send({ type: 'line', text: '' })
          }
          if (e.key === 'Escape') {
            send({ type: 'line', text: '' })
            e.currentTarget.blur()
          }
        }}
      />
      <span data-testid="say" aria-live="polite">
        {said}
      </span>
      {ui.say?.act && !ui.confirm && (
        <button type="button" data-testid="undo" onClick={ui.say.act.run}>
          {ui.say.act.label}
        </button>
      )}
    </footer>
  )
}
