// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { api } from '../api'

const AUTHOR_X_URL = 'https://x.com/ga_vasques'

export function MadeInBrazilFooter({ className = '' }: { className?: string }) {
  return (
    <div
      className={`titlebar-no-drag flex flex-wrap items-center justify-center gap-1.5 text-[11.5px] leading-4 text-tertiary ${className}`}
    >
      <span>Made in Brazil</span>
      <svg
        width="16"
        height="11"
        viewBox="0 0 22 15"
        role="img"
        aria-label="Brazil"
        className="shrink-0 rounded-[2px] ring-1 ring-black/10"
      >
        <rect width="22" height="15" rx="2" fill="#009B3A" />
        <polygon points="11,1.6 19.6,7.5 11,13.4 2.4,7.5" fill="#FFDF00" />
        <circle cx="11" cy="7.5" r="3.4" fill="#002776" />
        <path
          d="M7.9 6.7c2.1-.6 4.4-.2 6.3 1.2"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="0.8"
          strokeLinecap="round"
        />
      </svg>
      <span>- por Guilherme Vasques</span>
      <button
        type="button"
        onClick={() => void api.appOpenExternal(AUTHOR_X_URL)}
        className="inline-flex items-center gap-1 font-medium text-primary underline decoration-primary/30 underline-offset-2 transition-colors hover:decoration-primary"
      >
        <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
        <span>@ga_vasques</span>
      </button>
    </div>
  )
}
