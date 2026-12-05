import { resolveMx } from "node:dns/promises";

export type EmailValidationResult =
  | { ok: true; normalizedEmail: string; domain: string }
  | { ok: false; error: string; code: string };

const EMAIL_SYNTAX =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

const RESERVED_OR_FAKE_DOMAINS = new Set([
  "example.com",
  "example.net",
  "example.org",
  "test.com",
  "test.net",
  "test.org",
  "testing.com",
  "invalid",
  "localhost",
  "localdomain",
  "domain.com",
  "email.com",
  "sample.com",
  "fake.com",
  "asdf.com",
  "qwerty.com",
  "aaa.com",
  "abc.com",
  "xyz.test",
]);

const COMMON_DOMAIN_TYPOS: Record<string, string> = {
  "gamil.com": "gmail.com",
  "gmial.com": "gmail.com",
  "gnail.com": "gmail.com",
  "gmal.com": "gmail.com",
  "gmaill.com": "gmail.com",
  "gmail.con": "gmail.com",
  "gmail.co": "gmail.com",
  "gmail.cm": "gmail.com",
  "gmail.om": "gmail.com",
  "gmai.com": "gmail.com",
  "yaho.com": "yahoo.com",
  "yahooo.com": "yahoo.com",
  "yhoo.com": "yahoo.com",
  "yahoo.con": "yahoo.com",
  "hotmial.com": "hotmail.com",
  "hotmal.com": "hotmail.com",
  "hotmail.con": "hotmail.com",
  "outlok.com": "outlook.com",
  "outllok.com": "outlook.com",
  "outlook.con": "outlook.com",
  "iclod.com": "icloud.com",
  "icoud.com": "icloud.com",
  "icloud.con": "icloud.com",
};

// Curated blocklist of well-known disposable / temporary burner email providers
const DISPOSABLE_DOMAINS = new Set([
  "10minutemail.com",
  "10minutemail.net",
  "10minmail.com",
  "20minutemail.com",
  "33mail.com",
  "anonbox.net",
  "binkmail.com",
  "bobmail.info",
  "burnermail.io",
  "byom.de",
  "crazymailing.com",
  "deadaddress.com",
  "despam.it",
  "discard.email",
  "discardmail.com",
  "disposableaddress.com",
  "disposableemailaddresses.com",
  "disposableinbox.com",
  "dispostable.com",
  "dodgeit.com",
  "dodgit.com",
  "dropmail.me",
  "dumpmail.de",
  "e4ward.com",
  "emailondeck.com",
  "emailtemporario.com.br",
  "fakeinbox.com",
  "fakemail.net",
  "fakemailgenerator.com",
  "filzmail.com",
  "fmail.co.uk",
  "getairmail.com",
  "getnada.com",
  "getonemail.com",
  "grr.la",
  "guerrillamail.biz",
  "guerrillamail.com",
  "guerrillamail.de",
  "guerrillamail.info",
  "guerrillamail.net",
  "guerrillamail.org",
  "guerrillamailblock.com",
  "harakirimail.com",
  "hatespam.org",
  "imgof.com",
  "imstations.com",
  "inboxalias.com",
  "inboxbear.com",
  "incognitomail.org",
  "instant-mail.de",
  "jetable.org",
  "junk1e.com",
  "kasmail.com",
  "klzlk.com",
  "koszmail.pl",
  "kurzepost.de",
  "mail-temporaire.fr",
  "mail.tm",
  "mailcatch.com",
  "maildrop.cc",
  "mailexpire.com",
  "mailforspam.com",
  "mailimate.com",
  "mailin8r.com",
  "mailinator.com",
  "mailinator.net",
  "mailinator.org",
  "mailinator2.com",
  "mailnesia.com",
  "mailnull.com",
  "mailsac.com",
  "mailscrap.com",
  "mailtemp.info",
  "mailtothis.com",
  "mintemail.com",
  "moakt.com",
  "mohmal.com",
  "mt2015.com",
  "mytemp.email",
  "mytrashmail.com",
  "nada.email",
  "no-spam.ws",
  "noclickemail.com",
  "nomail.xl.cx",
  "nospam.ze.tc",
  "nowmymail.com",
  "objectmail.com",
  "obobbo.com",
  "oneoffemail.com",
  "owlpic.com",
  "pokemail.net",
  "proxymail.eu",
  "putthisinyourspamdatabase.com",
  "quickinbox.com",
  "rcpt.at",
  "receiveee.com",
  "sharklasers.com",
  "shieldedmail.com",
  "shortmail.net",
  "sibmail.com",
  "sogetthis.com",
  "spam4.me",
  "spamavert.com",
  "spambob.com",
  "spambog.com",
  "spambox.us",
  "spamcero.com",
  "spamcorptastic.com",
  "spamex.com",
  "spamfree24.org",
  "spamgourmet.com",
  "spamherelots.com",
  "spamhole.com",
  "spaml.com",
  "spammotel.com",
  "spamobox.com",
  "spamslicer.com",
  "spamspot.com",
  "spamthis.co.uk",
  "superrito.com",
  "teleworm.us",
  "temp-mail.io",
  "temp-mail.org",
  "temp-mail.ru",
  "tempail.com",
  "tempalias.com",
  "tempe-mail.com",
  "tempemail.co.za",
  "tempemail.com",
  "tempemail.net",
  "tempinbox.co.uk",
  "tempinbox.com",
  "tempmail.com",
  "tempmail.de",
  "tempmail.eu",
  "tempmail.net",
  "tempmail.plus",
  "tempmailaddress.com",
  "tempmailo.com",
  "temporaryemail.net",
  "temporaryforwarding.com",
  "temporaryinbox.com",
  "thankyou2010.com",
  "thisisnotmyrealemail.com",
  "throwam.com",
  "throwawayemailaddress.com",
  "throwawaymail.com",
  "tmail.ws",
  "tmailinator.com",
  "trash-amil.com",
  "trash-mail.at",
  "trash-mail.com",
  "trash2009.com",
  "trashdevil.com",
  "trashemail.de",
  "trashmail.at",
  "trashmail.com",
  "trashmail.de",
  "trashmail.me",
  "trashmail.net",
  "trashmail.org",
  "trashymail.com",
  "trbvm.com",
  "tyldd.com",
  "wegwerfadresse.de",
  "wegwerfemail.com",
  "wegwerfemail.de",
  "wegwerfmail.de",
  "wegwerfmail.net",
  "wegwerfmail.org",
  "wh4f.org",
  "yopmail.com",
  "yopmail.fr",
  "yopmail.net",
  "zippymail.info",
]);

function isDisposableOrReserved(domain: string): boolean {
  if (RESERVED_OR_FAKE_DOMAINS.has(domain) || DISPOSABLE_DOMAINS.has(domain)) {
    return true;
  }

  // Also check parent domain for subdomains of known disposable hosts
  const parts = domain.split(".");
  if (parts.length > 2) {
    const parent = parts.slice(-2).join(".");
    if (DISPOSABLE_DOMAINS.has(parent) || RESERVED_OR_FAKE_DOMAINS.has(parent)) {
      return true;
    }
  }

  return false;
}

async function hasValidMxRecord(domain: string): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("MX_TIMEOUT")), 4000);
    });

    const records = await Promise.race([resolveMx(domain), timeoutPromise]);
    if (!Array.isArray(records) || records.length === 0) {
      return false;
    }

    // Reject RFC 7505 null MX (exchange === "" or ".")
    return records.some(
      (record) =>
        typeof record.exchange === "string" &&
        record.exchange.trim().length > 0 &&
        record.exchange.trim() !== "."
    );
  } catch (err) {
    const code =
      err && typeof err === "object" && "code" in err
        ? String((err as { code?: unknown }).code)
        : "";
    // Definitely non-existent domain or no mail server configured
    if (
      code === "ENOTFOUND" ||
      code === "ENODATA" ||
      code === "SERVFAIL" ||
      code === "REFUSED"
    ) {
      return false;
    }
    // Temporary DNS resolver timeout: fail closed for anti-bot protection
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function validateActiveEmail(
  rawEmail: string
): Promise<EmailValidationResult> {
  const normalized = rawEmail.trim().toLowerCase();

  if (!normalized || normalized.length > 254 || !EMAIL_SYNTAX.test(normalized)) {
    return {
      ok: false,
      code: "INVALID_FORMAT",
      error: "Format alamat email tidak valid. Gunakan alamat email asli Anda.",
    };
  }

  const atIndex = normalized.lastIndexOf("@");
  const localPart = normalized.slice(0, atIndex);
  const domain = normalized.slice(atIndex + 1);

  if (localPart.length === 0 || localPart.length > 64 || !domain.includes(".")) {
    return {
      ok: false,
      code: "INVALID_FORMAT",
      error: "Alamat email tidak valid.",
    };
  }

  const typoSuggestion = COMMON_DOMAIN_TYPOS[domain];
  if (typoSuggestion) {
    return {
      ok: false,
      code: "DOMAIN_TYPO",
      error: `Domain email sepertinya salah ketik. Maksud Anda ${localPart}@${typoSuggestion}?`,
    };
  }

  if (isDisposableOrReserved(domain)) {
    return {
      ok: false,
      code: "DISPOSABLE_EMAIL",
      error:
        "Email sementara atau domain fiktif tidak diizinkan. Gunakan email pribadi aktif (misalnya Gmail, Outlook, Yahoo, atau domain perusahaan Anda).",
    };
  }

  const mxValid = await hasValidMxRecord(domain);
  if (!mxValid) {
    return {
      ok: false,
      code: "NO_MAIL_SERVER",
      error:
        "Domain email ini tidak memiliki server penerima email (MX) yang aktif. Pastikan alamat email Anda benar dan dapat menerima tautan verifikasi.",
    };
  }

  return {
    ok: true,
    normalizedEmail: normalized,
    domain,
  };
}

export function validateRegistrationPassword(password: string): string | null {
  if (password.length < 8) {
    return "Kata sandi minimal 8 karakter.";
  }
  if (password.length > 128) {
    return "Kata sandi maksimal 128 karakter.";
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return "Kata sandi harus mengandung minimal 1 huruf dan 1 angka.";
  }
  return null;
}
