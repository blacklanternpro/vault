/**
 * Claude wrote this and it has not been touched since: one arrow after the
 * name, in every place a row is drawn, said in words to a screen reader and on
 * hover (VOICE `claude-marker`). It marks the row; it never colours it.
 */
export function ByClaude({ className }: { className: string }) {
  return (
    <span className={className} role="img" aria-label="Claude wrote this" title="Claude wrote this">
      ←
    </span>
  )
}
