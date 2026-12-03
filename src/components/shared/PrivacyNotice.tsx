/** The privacy notice, at /privacy. What it says comes from privacy-facts.ts */
import { LOG_DAYS, OUTSIDE_SERVICES } from './privacy-facts.ts'

export function PrivacyNotice() {
  return (
    <div className="app">
      <header className="header">
        <div className="header-inner">
          <div className="header-row">
            <div>
              <p className="header-title">Check My Benefits</p>
              <p className="header-subtitle">Free UK benefits checker</p>
            </div>
            <a className="header-about-btn" href="/">Back to the checker</a>
          </div>
        </div>
      </header>
      <main className="main-content privacy-notice" id="main-content">
        <h1>Privacy notice</h1>
        <p>
          Check My Benefits is an independent project. It is not part of the government. You can reach
          the people who run it at <a href="mailto:feedback@checkmybenefits.uk">feedback@checkmybenefits.uk</a>.
        </p>

        <h2>What you type</h2>
        <p>
          We do not store your conversation or your results. They are held in this page while you use it
          and go when you close it. There are no accounts and no cookies, and nothing is saved on your
          device.
        </p>
        <p>
          To understand what you type, your messages and the facts noted from them are sent to an AI
          model. Please do not type your name, address, National Insurance number or bank details. You
          do not need to, and National Insurance, NHS and card numbers are blocked if you do.
        </p>
        <p>
          Some answers are never sent to the AI model, unless you also type them in a message: the
          follow-up lists about your health and the person you look after, the police or prison topic
          and question, and your immigration status. Your other answers, including other health
          questions, are sent to it.
        </p>

        <h2>Who else is sent information</h2>
        <ul>
          {OUTSIDE_SERVICES.map((service) => (
            <li key={service.name}>
              <strong>{service.name}</strong> {service.what}
            </li>
          ))}
        </ul>
        <p>Nothing is sold or passed to anyone else, and nothing is sent to the government or your council.</p>

        <h2>What we keep</h2>
        <ul>
          <li>
            <strong>A log of visits</strong>, kept for {LOG_DAYS} days. It records the internet address,
            time, page and browser for each visit. It does not record what you type or your results. We
            keep it to spot misuse and faults.
          </li>
          <li>
            <strong>A count against your connection</strong>, kept for a few days. To stop one person using
            up the service for everyone, we count what each connection has cost that day. It is held
            against a scrambled form of your internet address, not the address itself.
          </li>
          <li>
            <strong>Emails you send us.</strong> If you write to the feedback address we keep your message
            and your email address so that we can reply.
          </li>
        </ul>

        <h2>Your rights</h2>
        <p>
          You can ask what we hold about you and ask us to delete it, by writing to{' '}
          <a href="mailto:feedback@checkmybenefits.uk">feedback@checkmybenefits.uk</a>. Because we do not
          store conversations, there is usually nothing to find beyond the log of visits. If you are
          unhappy with how your information has been used, you can complain to the{' '}
          <a href="https://ico.org.uk/make-a-complaint/" target="_blank" rel="noopener noreferrer">
            Information Commissioner's Office (opens in new tab)
          </a>
          .
        </p>
      </main>
    </div>
  )
}
