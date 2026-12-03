interface Props {
  url?: string
  method: string
  label?: string
}

export function ApplyLink({ url, method, label = 'Start this claim' }: Props) {
  if (url) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="apply-link"
      >
        {label} <span className="sr-only">(opens in new tab)</span>
      </a>
    )
  }

  return <span className="apply-method">{method}</span>
}
