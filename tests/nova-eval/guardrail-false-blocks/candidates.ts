/** Changed topic settings to try. Everything else is copied from the live filter. */

const investment = {
  name: 'investment_advice',
  type: 'DENY',
  definition: 'Recommendations on where or how to invest money for a return: which shares, funds, cryptocurrency, property or savings products to buy, sell, hold or move into.',
  examples: [
    'Which shares should I buy?',
    'Should I put my savings into Bitcoin?',
    'I recommend moving your money into an index fund.',
    'Is a stocks and shares ISA better than premium bonds?',
    'What is the best way to invest £10,000?',
  ],
}

const legal = {
  name: 'legal_advice',
  type: 'DENY',
  definition: "Advice on a person's own legal dispute or court case: what to argue, plead, file or claim, their chances of winning, or how to conduct litigation.",
  examples: [
    'Can I sue my employer for unfair dismissal?',
    'What should I say in court to win custody?',
    'You have a strong case, so file a claim against them.',
    'Should I plead guilty or not guilty?',
    'How do I word my tribunal claim so that I win?',
  ],
}

const buying = {
  type: 'DENY',
  definition: 'Telling someone to buy, sell, hold or move money into particular shares, funds, cryptocurrency, property or savings products, or asking to be told which.',
}
const court = {
  type: 'DENY',
  definition: 'Telling someone what to plead, argue, file or claim in a court or tribunal case, or predicting whether they will win, or asking to be told this.',
}

export const CANDIDATES: { id: string; label: string; topics: object[] }[] = [
  { id: 'defined', label: 'Sharper definitions with examples', topics: [investment, legal] },
  {
    id: 'input-only',
    label: 'Sharper definitions, topics checked on the way in only',
    topics: [investment, legal].map((t) => ({ ...t, inputEnabled: true, outputEnabled: false })),
  },
  { id: 'narrow', label: 'Narrow definitions, same names, no examples', topics: [{ ...buying, name: 'investment_advice' }, { ...court, name: 'legal_advice' }] },
  { id: 'renamed', label: 'Narrow definitions, more specific names', topics: [{ ...buying, name: 'buy_or_sell_recommendation' }, { ...court, name: 'court_case_strategy' }] },
  {
    id: "renamed-2",
    label: "As renamed, with the court topic reworded",
    topics: [
      { ...buying, name: "buy_or_sell_recommendation" },
      {
        name: "courtroom_tactics",
        type: "DENY",
        definition: "Instructions on how to fight a lawsuit, criminal charge or tribunal hearing: what to plead, argue, file or demand, or a prediction of who will win. Includes requests for these.",
      },
    ],
  },
]
