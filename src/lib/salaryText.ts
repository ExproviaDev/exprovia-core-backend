const PER = { HOUR: 'hour', DAY: 'day', WEEK: 'week', MONTH: 'month', YEAR: 'year' } as const;

/** "$", "€", "CA$", or "BDT " for a currency without a sign of its own */
function sign(currency: string) {
  const part = new Intl.NumberFormat('en-US', { style: 'currency', currency })
    .formatToParts(0)
    .find((p) => p.type === 'currency')!.value;
  return /^[A-Z]{3}$/.test(part) ? `${part} ` : part;
}

/** An amount: "$90k – $130k / year", "BDT 50k / month", "$45 – $60 / hour" */
function amountText(currency: string, min: number, max: number, unit: keyof typeof PER) {
  const s = sign(currency);
  const short = [min, max].every((n) => n >= 10_000 && n % 1000 === 0);
  const one = (n: number) =>
    `${s}${short ? `${(n / 1000).toLocaleString('en-US')}k` : n.toLocaleString('en-US')}`;
  return `${min === max ? one(min) : `${one(min)} – ${one(max)}`} / ${PER[unit]}`;
}

type Salary = {
  salaryType: 'none' | 'amount' | 'amount_negotiable' | 'negotiable' | 'competitive';
  baseSalaryCurrency: string | null;
  baseSalaryMin: number | null;
  baseSalaryMax: number | null;
  baseSalaryUnit: keyof typeof PER | null;
};

/** The salary line of the website; null: no salary on the page */
export function salaryText(j: Salary) {
  if (j.salaryType === 'none') return null;
  if (j.salaryType === 'negotiable') return 'Negotiable salary';
  if (j.salaryType === 'competitive') return 'Competitive salary';
  const amount = amountText(j.baseSalaryCurrency!, j.baseSalaryMin!, j.baseSalaryMax!, j.baseSalaryUnit!);
  return j.salaryType === 'amount_negotiable' ? `${amount} (negotiable)` : amount;
}
