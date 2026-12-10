import { useVault } from './useVault'

/*
 * STUB (Track B replaces it): the board's pane and its ground. While the
 * directory is open the board is tucked, and its ground opens it.
 */
export function Board() {
  const { send } = useVault()
  return (
    <section className="brd" data-testid="board" aria-label="Board">
      <button type="button" className="ground" aria-label="open the board" onClick={() => send({ type: 'face', face: 'board' })} />
    </section>
  )
}
