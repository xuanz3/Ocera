import { useRef } from 'react'
import { Search, X } from 'lucide-react'

type SearchProps = {
  value: string
  onChange: (value: string) => void
  placeholder: string
  'aria-label'?: string
  className?: string
  clearLabel: string
}

/** One focus boundary. Keep both buttons and form-label layout outside the input. */
export function SearchField({
  value,
  onChange,
  placeholder,
  className = '',
  clearLabel,
  ...props
}: SearchProps) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <div
      className={'query-field ' + className}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.focus()
      }}
    >
      <Search size={16} aria-hidden />
      <input
        className="bare"
        ref={ref}
        type="search"
        placeholder={placeholder}
        aria-label={props['aria-label'] ?? placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button
          type="button"
          aria-label={clearLabel}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            onChange('')
            ref.current?.focus({ preventScroll: true })
          }}
        >
          <X size={15} aria-hidden />
        </button>
      )}
    </div>
  )
}
