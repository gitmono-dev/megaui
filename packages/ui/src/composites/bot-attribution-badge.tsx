// BOT-18: Pure presentational dual-principal Bot attribution badge (all copy caller-supplied for i18n).
import { cn } from "../lib/cn"
import { Badge } from "../ui/badge"

export interface BotAttributionBadgeProps {
  /** Plain-text Bot display name (safely escaped by React). */
  botDisplayName: string
  /** Localized short Bot tag label (e.g. "Bot" / "机器人"). */
  botTagLabel: string
  /** Localized delegated-by label (e.g. "via Alice" / "由 Alice 委托"). */
  delegatedLabel: string
  /** Optional explicit accessible label; defaults to a combined summary. */
  ariaLabel?: string
  className?: string
}

export function BotAttributionBadge({
  ariaLabel,
  botDisplayName,
  botTagLabel,
  className,
  delegatedLabel,
}: BotAttributionBadgeProps) {
  const computedAriaLabel =
    ariaLabel ?? `${botDisplayName} (${botTagLabel}) · ${delegatedLabel}`

  return (
    <span
      aria-label={computedAriaLabel}
      className={cn(
        "inline-flex flex-wrap items-center gap-1 text-xs text-muted-foreground",
        className,
      )}
      data-slot="bot-attribution-badge"
      data-testid="bot-attribution-badge"
    >
      <Badge
        className="px-1.5 py-0 text-[10px] leading-4"
        data-slot="bot-attribution-tag"
        variant="secondary"
      >
        {botTagLabel}
      </Badge>
      <span className="font-medium text-foreground" data-slot="bot-attribution-name">
        {botDisplayName}
      </span>
      <span className="text-muted-foreground" data-slot="bot-attribution-delegated">
        {delegatedLabel}
      </span>
    </span>
  )
}
