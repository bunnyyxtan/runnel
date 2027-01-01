// NEAR's restricted places, from docs.near-intents.org/security-compliance/restricted-jurisdictions (read 27 December 2026).
const COUNTRIES = new Set(['BY', 'CF', 'CU', 'CD', 'HT', 'IR', 'IQ', 'KW', 'LB', 'LY', 'ML', 'MM', 'KP', 'PG', 'RU', 'SO', 'SS', 'SD', 'SY', 'VE', 'YE']);
// ISO 3166-2:UA codes for Crimea, Donetsk, Kherson, Luhansk, Sevastopol, Zaporizhzhia.
const UKRAINE_REGIONS = new Set(['43', '14', '65', '09', '40', '23']);

export interface Place {
  country?: string | undefined;
  region?: string | undefined;
}
export const isRestricted = ({ country, region }: Place): boolean =>
  COUNTRIES.has(country ?? '') || (country === 'UA' && UKRAINE_REGIONS.has(region ?? ''));
