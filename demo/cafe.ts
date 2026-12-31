import type Anthropic from '@anthropic-ai/sdk'

/** Tools for an invented café, so that Claude has something to look up and something to ask for. */

const prices: Record<string, number> = { Espresso: 2.4, 'Flat white': 3.9, Croissant: 2.2, 'Cheese toast': 5.5 }
const SALES = {
  month: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'],
  revenue_eur: [8240, 7910, 9380, 10120, 11640, 12310],
  guests: [1510, 1433, 1702, 1829, 2075, 2190],
}

interface Tool { about: Anthropic.Beta.BetaTool; asksFirst: boolean; run: (input: Record<string, unknown>) => unknown }

export const TOOLS: Record<string, Tool> = {
  get_sales: {
    asksFirst: false,
    about: {
      name: 'get_sales', description: 'Gives the revenue and the number of guests of the café for each month of this year.',
      input_schema: { type: 'object', properties: {}, additionalProperties: false }, eager_input_streaming: true,
    },
    run: () => SALES,
  },
  get_prices: {
    asksFirst: false,
    about: {
      name: 'get_prices', description: 'Gives the price of every product of the café in euros.',
      input_schema: { type: 'object', properties: {}, additionalProperties: false }, eager_input_streaming: true,
    },
    run: () => prices,
  },
  set_price: {
    asksFirst: true,
    about: {
      name: 'set_price', description: 'Changes the price of one product. The person is asked before it happens, so call it without asking them yourself.',
      input_schema: {
        type: 'object', required: ['product', 'price_eur'], additionalProperties: false,
        properties: { product: { type: 'string', enum: Object.keys(prices) }, price_eur: { type: 'number' } },
      },
      eager_input_streaming: true,
    },
    run: ({ product, price_eur }) => {
      const before = prices[product as string]
      prices[product as string] = price_eur as number
      return { product, before, now: price_eur }
    },
  },
}

/** What is wrong with the input of a tool. Input that arrives while it is written can be cut off or wrong. */
export function wrongWith(name: string, input: unknown): string | undefined {
  if (!TOOLS[name]) return `There is no tool called ${name}.`
  if (typeof input !== 'object' || input === null) return 'The input is not an object.'
  if (name !== 'set_price') return undefined
  const { product, price_eur } = input as Record<string, unknown>
  if (typeof product !== 'string' || !(product in prices)) return 'There is no such product.'
  return typeof price_eur === 'number' && price_eur > 0 && price_eur < 1000 ? undefined : 'The price must be between 0 and 1000 euros.'
}
