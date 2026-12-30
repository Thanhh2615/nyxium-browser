export interface CountryLocaleSpec {
  countryCode: string;
  defaultTimezone: string;
  primaryLocale: string;
  acceptLanguage: string;
  languages: string[];
  validTimezones: string[];
}

const US_DEFAULT: CountryLocaleSpec = {
  countryCode: "US",
  defaultTimezone: "America/New_York",
  primaryLocale: "en-US",
  acceptLanguage: "en-US,en;q=0.9",
  languages: ["en-US", "en"],
  validTimezones: [
    "America/New_York",
    "America/Chicago",
    "America/Denver",
    "America/Los_Angeles",
    "America/Phoenix",
    "America/Anchorage",
    "Pacific/Honolulu",
  ],
};

const COUNTRY_TABLE: Record<string, CountryLocaleSpec> = {
  US: US_DEFAULT,
  GB: {
    countryCode: "GB",
    defaultTimezone: "Europe/London",
    primaryLocale: "en-GB",
    acceptLanguage: "en-GB,en;q=0.9",
    languages: ["en-GB", "en"],
    validTimezones: ["Europe/London"],
  },
  CA: {
    countryCode: "CA",
    defaultTimezone: "America/Toronto",
    primaryLocale: "en-CA",
    acceptLanguage: "en-CA,en;q=0.9,fr-CA;q=0.8",
    languages: ["en-CA", "en", "fr-CA"],
    validTimezones: ["America/Toronto", "America/Vancouver", "America/Edmonton", "America/Halifax"],
  },
  AU: {
    countryCode: "AU",
    defaultTimezone: "Australia/Sydney",
    primaryLocale: "en-AU",
    acceptLanguage: "en-AU,en;q=0.9",
    languages: ["en-AU", "en"],
    validTimezones: ["Australia/Sydney", "Australia/Melbourne", "Australia/Perth", "Australia/Brisbane"],
  },
  VN: {
    countryCode: "VN",
    defaultTimezone: "Asia/Ho_Chi_Minh",
    primaryLocale: "vi-VN",
    acceptLanguage: "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
    languages: ["vi-VN", "vi", "en-US", "en"],
    validTimezones: ["Asia/Ho_Chi_Minh", "Asia/Saigon"],
  },
  JP: {
    countryCode: "JP",
    defaultTimezone: "Asia/Tokyo",
    primaryLocale: "ja-JP",
    acceptLanguage: "ja-JP,ja;q=0.9,en-US;q=0.8,en;q=0.7",
    languages: ["ja-JP", "ja", "en-US"],
    validTimezones: ["Asia/Tokyo"],
  },
  KR: {
    countryCode: "KR",
    defaultTimezone: "Asia/Seoul",
    primaryLocale: "ko-KR",
    acceptLanguage: "ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7",
    languages: ["ko-KR", "ko", "en-US"],
    validTimezones: ["Asia/Seoul"],
  },
  DE: {
    countryCode: "DE",
    defaultTimezone: "Europe/Berlin",
    primaryLocale: "de-DE",
    acceptLanguage: "de-DE,de;q=0.9,en;q=0.8",
    languages: ["de-DE", "de", "en"],
    validTimezones: ["Europe/Berlin"],
  },
  FR: {
    countryCode: "FR",
    defaultTimezone: "Europe/Paris",
    primaryLocale: "fr-FR",
    acceptLanguage: "fr-FR,fr;q=0.9,en;q=0.8",
    languages: ["fr-FR", "fr", "en"],
    validTimezones: ["Europe/Paris"],
  },
  SG: {
    countryCode: "SG",
    defaultTimezone: "Asia/Singapore",
    primaryLocale: "en-SG",
    acceptLanguage: "en-SG,en;q=0.9,zh-SG;q=0.8",
    languages: ["en-SG", "en"],
    validTimezones: ["Asia/Singapore"],
  },
  NL: {
    countryCode: "NL",
    defaultTimezone: "Europe/Amsterdam",
    primaryLocale: "nl-NL",
    acceptLanguage: "nl-NL,nl;q=0.9,en;q=0.8",
    languages: ["nl-NL", "nl", "en"],
    validTimezones: ["Europe/Amsterdam"],
  },
  TH: {
    countryCode: "TH",
    defaultTimezone: "Asia/Bangkok",
    primaryLocale: "th-TH",
    acceptLanguage: "th-TH,th;q=0.9,en;q=0.8",
    languages: ["th-TH", "th", "en"],
    validTimezones: ["Asia/Bangkok"],
  },
  ID: {
    countryCode: "ID",
    defaultTimezone: "Asia/Jakarta",
    primaryLocale: "id-ID",
    acceptLanguage: "id-ID,id;q=0.9,en;q=0.8",
    languages: ["id-ID", "id", "en"],
    validTimezones: ["Asia/Jakarta", "Asia/Makassar", "Asia/Jayapura"],
  },
  TW: {
    countryCode: "TW",
    defaultTimezone: "Asia/Taipei",
    primaryLocale: "zh-TW",
    acceptLanguage: "zh-TW,zh;q=0.9,en;q=0.8",
    languages: ["zh-TW", "zh", "en"],
    validTimezones: ["Asia/Taipei"],
  },
  BR: {
    countryCode: "BR",
    defaultTimezone: "America/Sao_Paulo",
    primaryLocale: "pt-BR",
    acceptLanguage: "pt-BR,pt;q=0.9,en;q=0.8",
    languages: ["pt-BR", "pt", "en"],
    validTimezones: ["America/Sao_Paulo", "America/Manaus", "America/Fortaleza"],
  },
  IN: {
    countryCode: "IN",
    defaultTimezone: "Asia/Kolkata",
    primaryLocale: "en-IN",
    acceptLanguage: "en-IN,en;q=0.9,hi;q=0.8",
    languages: ["en-IN", "en", "hi"],
    validTimezones: ["Asia/Kolkata", "Asia/Calcutta"],
  },
};

export function resolveLocaleForCountry(countryCode: string): CountryLocaleSpec {
  const norm = countryCode.trim().toUpperCase();
  return COUNTRY_TABLE[norm] ?? US_DEFAULT;
}

export function validateIanaTimezone(timezoneId: string): boolean {
  const trimmed = timezoneId.trim();
  if (trimmed.length === 0) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

export function isTimezonePlausibleForCountry(timezoneId: string, countryCode: string): boolean {
  const normCountry = countryCode.trim().toUpperCase();
  const entry = COUNTRY_TABLE[normCountry];
  if (entry === undefined) {
    return validateIanaTimezone(timezoneId);
  }
  return entry.validTimezones.includes(timezoneId.trim());
}

export function detectCountryCodeForTimezone(timezoneId: string | undefined): string | undefined {
  const tz = typeof timezoneId === "string" ? timezoneId.trim() : "";
  if (tz.length === 0) return undefined;
  const low = tz.toLowerCase();
  for (const [code, entry] of Object.entries(COUNTRY_TABLE)) {
    if (entry.defaultTimezone.toLowerCase() === low) return code;
    if (entry.validTimezones.some((candidate) => candidate.toLowerCase() === low)) {
      return code;
    }
  }
  return undefined;
}
