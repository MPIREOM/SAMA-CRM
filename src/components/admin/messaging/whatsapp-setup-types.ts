// Serializable status shared by the WhatsApp setup page (server) and its
// view (client). Contains no secrets — only presence flags and Meta metadata.

/** Steps 1–2 when the number runs through YCloud. */
export interface YCloudConnectionStatus {
  env: { number: boolean; webhookSecret: boolean };
  number: {
    error: string | null;
    display: string | null;
    verifiedName: string | null;
    qualityRating: string | null;
    /** CONNECTED once the number can send. */
    status: string | null;
    messagingLimit: string | null;
    wabaId: string | null;
  };
  webhookUrl: string;
  webhookEvents: string[];
  endpoint: { error: string | null; found: boolean; status: string | null; missingEvents: string[] };
}

export interface WhatsAppSetupStatus {
  /** Set when YCloud is the provider; the Meta token and webhook sections are then empty and not shown. */
  ycloud: YCloudConnectionStatus | null;
  /** Which environment variables are present (values never leave the server). */
  env: {
    accessToken: boolean;
    phoneNumberId: boolean;
    businessAccountId: boolean;
    appId: boolean;
    appSecret: boolean;
    verifyToken: boolean;
    forwardUrl: string | null;
    forwardSenders: string[];
  };
  /** Callback URL this deployment expects Meta to call. */
  callbackUrl: string;
  token: {
    ok: boolean;
    error: string | null;
    appId: string | null;
    type: string | null;
    expiresAt: number | null;
    isValid: boolean;
    scopes: string[];
  };
  phone: {
    ok: boolean;
    error: string | null;
    id: string | null;
    displayPhoneNumber: string | null;
    verifiedName: string | null;
    qualityRating: string | null;
    codeVerificationStatus: string | null;
  };
  wabaId: string | null;
  /** Where the account id came from / why it could not be found. */
  wabaNotes: string[];
  /** Account id saved from the setup page (settings), if any. */
  storedWabaId: string;
  /** Meta app id saved from the setup page (settings), if any. */
  storedAppId: string;
  webhook: {
    ok: boolean;
    error: string | null;
    /** Apps subscribed to the WABA and their per-WABA callback overrides. */
    apps: { id: string | null; name: string | null; overrideCallbackUri: string | null }[];
    /** App-level callback (what the Meta dashboard shows) when the app id + secret are known. */
    appCallbackUrl: string | null;
    appCallbackError: string | null;
    /** True when this deployment's callback URL is the active target for the number. */
    pointsHere: boolean;
    /** Meta's effective targets for the phone number (most specific wins): phone → account → app. */
    phone: { phoneNumber: string | null; whatsappBusinessAccount: string | null; application: string | null } | null;
    phoneError: string | null;
  };
  templates: {
    ok: boolean;
    error: string | null;
    rows: {
      kind: string;
      name: string;
      language: string;
      /** Meta template id, when it exists. */
      id: string | null;
      status: string; // APPROVED | PENDING | REJECTED | PAUSED | MISSING | …
      /** Category as Meta holds it. */
      category: string | null;
      /** Category the code intends (MESSAGE_KIND_CATEGORY). */
      expectedCategory: string;
      /** Meta's verdict when it disagrees with the category (INCORRECT_CATEGORY). */
      correctCategory: string | null;
      /** Whether Meta's body equals the code's body; null when unknown. */
      bodyMatches: boolean | null;
      rejectedReason: string | null;
      issues: string[];
    }[];
  };
  /** The marketing template pack (src/lib/messaging/templates/marketing-pack.ts) as Meta holds it. */
  marketing: {
    ok: boolean;
    error: string | null;
    rows: {
      name: string;
      title: { en: string; ar: string };
      language: string;
      id: string | null;
      status: string; // APPROVED | PENDING | REJECTED | PAUSED | MISSING | …
      category: string | null;
      correctCategory: string | null;
      rejectedReason: string | null;
    }[];
  };
}

export interface TemplateCreateOutcome {
  name: string;
  language: string;
  ok: boolean;
  status: string | null;
  error: string | null;
  /** What the button did for this row. */
  action: "created" | "resubmitted" | "unchanged" | "failed";
}
