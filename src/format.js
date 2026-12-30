const php = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
const whole = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 });

/** Pesos, as stored in the database. */
export const money = pesos => php.format(Number(pesos) || 0);
/** Integer cents, as used in calculations. */
export const peso = cents => php.format((cents || 0) / 100);
/** No centavos, for chart labels. */
export const roundPeso = cents => whole.format((cents || 0) / 100);
