/**
 * Pure loan/mortgage amortization (including 0% interest) and compound interest calculators.
 */

export const MAX_LOAN_YEARS = 50; // 600 monthly periods cap

export interface LoanInputs {
  principal: number;
  annualRatePercent: number;
  termYears: number;
}

export const DEFAULT_LOAN_INPUTS: LoanInputs = {
  principal: 250_000,
  annualRatePercent: 6.5,
  termYears: 30,
};

export interface AmortizationRow {
  month: number;
  payment: number;
  principalPaid: number;
  interestPaid: number;
  remainingBalance: number;
}

export interface LoanResult {
  monthlyPayment: number;
  totalPaid: number;
  totalInterest: number;
  schedule: AmortizationRow[];
  error: string | null;
}

export type CompoundingFrequency = 'monthly' | 'quarterly' | 'annually';

export interface CompoundInputs {
  principal: number;
  monthlyContribution: number;
  annualRatePercent: number;
  frequency: CompoundingFrequency;
  years: number;
}

export const DEFAULT_COMPOUND_INPUTS: CompoundInputs = {
  principal: 10_000,
  monthlyContribution: 500,
  annualRatePercent: 7,
  frequency: 'monthly',
  years: 20,
};

export interface CompoundYearRow {
  year: number;
  totalContributed: number;
  totalInterest: number;
  endingBalance: number;
}

export interface CompoundResult {
  finalBalance: number;
  totalContributed: number;
  totalInterest: number;
  yearlySchedule: CompoundYearRow[];
  error: string | null;
}

function round2(n: number): number {
  const r = Math.round((n + Number.EPSILON) * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

export function formatMoney2(n: number): string {
  return round2(n).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function calculateLoanAmortization(inputs: LoanInputs): LoanResult {
  const empty: LoanResult = {
    monthlyPayment: 0,
    totalPaid: 0,
    totalInterest: 0,
    schedule: [],
    error: null,
  };

  if (!Number.isFinite(inputs.principal) || inputs.principal <= 0) {
    return { ...empty, error: 'Loan principal must be greater than 0.' };
  }
  if (!Number.isFinite(inputs.annualRatePercent) || inputs.annualRatePercent < 0 || inputs.annualRatePercent > 100) {
    return { ...empty, error: 'Annual interest rate must be between 0% and 100%.' };
  }
  if (!Number.isFinite(inputs.termYears) || inputs.termYears <= 0 || inputs.termYears > MAX_LOAN_YEARS) {
    return { ...empty, error: `Loan term must be between 1 and ${MAX_LOAN_YEARS} years.` };
  }

  const totalMonths = Math.max(1, Math.round(inputs.termYears * 12));
  const monthlyRate = inputs.annualRatePercent / 100 / 12;

  const rawPayment =
    monthlyRate === 0
      ? inputs.principal / totalMonths
      : (inputs.principal * (monthlyRate * (1 + monthlyRate) ** totalMonths)) /
        ((1 + monthlyRate) ** totalMonths - 1);

  const monthlyPayment = round2(rawPayment);
  let balance = round2(inputs.principal);
  let totalPaid = 0;
  let totalInterest = 0;
  const schedule: AmortizationRow[] = [];

  for (let m = 1; m <= totalMonths; m++) {
    const interestPaid = monthlyRate === 0 ? 0 : round2(balance * monthlyRate);
    let principalPaid = round2(monthlyPayment - interestPaid);
    let payment = monthlyPayment;

    if (m === totalMonths || principalPaid > balance) {
      principalPaid = balance;
      payment = round2(principalPaid + interestPaid);
    }

    balance = Math.max(0, round2(balance - principalPaid));
    totalPaid = round2(totalPaid + payment);
    totalInterest = round2(totalInterest + interestPaid);

    schedule.push({
      month: m,
      payment,
      principalPaid,
      interestPaid,
      remainingBalance: balance,
    });
  }

  return {
    monthlyPayment,
    totalPaid,
    totalInterest,
    schedule,
    error: null,
  };
}

export function amortizationScheduleToCsv(rows: readonly AmortizationRow[]): string {
  const header = 'Month,Payment,Principal,Interest,Remaining Balance';
  const body = rows.map(
    (r) =>
      `${r.month},${r.payment.toFixed(2)},${r.principalPaid.toFixed(2)},${r.interestPaid.toFixed(2)},${r.remainingBalance.toFixed(2)}`,
  );
  return [header, ...body].join('\n');
}

export function calculateCompoundGrowth(inputs: CompoundInputs): CompoundResult {
  const empty: CompoundResult = {
    finalBalance: 0,
    totalContributed: 0,
    totalInterest: 0,
    yearlySchedule: [],
    error: null,
  };

  if (!Number.isFinite(inputs.principal) || inputs.principal < 0) {
    return { ...empty, error: 'Initial principal must be 0 or greater.' };
  }
  if (!Number.isFinite(inputs.monthlyContribution) || inputs.monthlyContribution < 0) {
    return { ...empty, error: 'Monthly contribution must be 0 or greater.' };
  }
  if (!Number.isFinite(inputs.annualRatePercent) || inputs.annualRatePercent < 0 || inputs.annualRatePercent > 100) {
    return { ...empty, error: 'Annual return rate must be between 0% and 100%.' };
  }
  if (!Number.isInteger(inputs.years) || inputs.years < 1 || inputs.years > MAX_LOAN_YEARS) {
    return { ...empty, error: `Investment horizon must be an integer between 1 and ${MAX_LOAN_YEARS} years.` };
  }

  const periodsPerYear =
    inputs.frequency === 'monthly' ? 12 : inputs.frequency === 'quarterly' ? 4 : 1;
  const monthsPerCompound = 12 / periodsPerYear;
  const periodicRate = inputs.annualRatePercent / 100 / periodsPerYear;

  let balance = inputs.principal;
  let totalContributed = inputs.principal;
  const yearlySchedule: CompoundYearRow[] = [];

  for (let yr = 1; yr <= inputs.years; yr++) {
    for (let m = 1; m <= 12; m++) {
      balance += inputs.monthlyContribution;
      totalContributed += inputs.monthlyContribution;
      if (m % monthsPerCompound === 0) {
        balance *= 1 + periodicRate;
      }
    }
    const endBal = round2(balance);
    const contrib = round2(totalContributed);
    yearlySchedule.push({
      year: yr,
      totalContributed: contrib,
      totalInterest: round2(endBal - contrib),
      endingBalance: endBal,
    });
  }

  const finalBalance = round2(balance);
  const roundedContrib = round2(totalContributed);

  return {
    finalBalance,
    totalContributed: roundedContrib,
    totalInterest: round2(finalBalance - roundedContrib),
    yearlySchedule,
    error: null,
  };
}
