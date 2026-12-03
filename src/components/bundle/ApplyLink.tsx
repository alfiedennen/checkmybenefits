interface Props {
  url?: string
  method: string
  label?: string
  /** What the claim is for. Read out with the link, so a list of the page's links is not the same words many times */
  name?: string
}

export function ApplyLink({ url, method, label = 'Start this claim', name }: Props) {
  if (url) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="apply-link"
      >
        {label} <span className="sr-only">{name && `for ${name} `}(opens in new tab)</span>
      </a>
    )
  }

  return <span className="apply-method">{method}</span>
}
