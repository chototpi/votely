// Type definitions for the official Pi Platform JavaScript SDK.

export interface PiAuthResult {
  user: {
    uid: string;
    username: string;
  };
  accessToken: string;
}

export interface PiPaymentDTO {
  identifier: string;
  amount?: number;
  memo?: string;
  metadata?: Record<string, unknown>;
  from_address?: string;
  to_address?: string;
  transaction?: { txid?: string; _id?: string } | null;
  status?: {
    developer_approved?: boolean;
    transaction_verified?: boolean;
    developer_completed?: boolean;
    cancelled?: boolean;
  };
}

export interface PiPaymentCallbacks {
  onReadyForServerApproval: (paymentId: string) => void | Promise<void>;
  onReadyForServerCompletion: (paymentId: string, txid: string) => void | Promise<void>;
  onCancel: (paymentId: string) => void;
  onError: (error: Error, payment?: PiPaymentDTO) => void;
}

export interface PiPaymentData {
  amount: number;
  memo: string;
  metadata: Record<string, unknown>;
}

declare global {
  interface Window {
    Pi: {
      Ads?: {
        isAdReady: (adType: "interstitial" | "rewarded") => Promise<{ type: "interstitial" | "rewarded"; ready: boolean }>;
        requestAd: (adType: "interstitial" | "rewarded") => Promise<{ type: "interstitial" | "rewarded"; result: "AD_LOADED" | "AD_FAILED_TO_LOAD" | "AD_NOT_AVAILABLE" | "ADS_NOT_SUPPORTED" }>;
        showAd: (adType: "interstitial" | "rewarded") => Promise<{
          type: "rewarded";
          result: "AD_REWARDED" | "AD_CLOSED" | "AD_DISPLAY_ERROR" | "AD_NETWORK_ERROR" | "AD_NOT_AVAILABLE" | "ADS_NOT_SUPPORTED" | "USER_UNAUTHENTICATED";
          adId?: string;
        } | { type: "interstitial"; result: "AD_CLOSED" | "AD_DISPLAY_ERROR" | "AD_NETWORK_ERROR" | "AD_NOT_AVAILABLE" }>;
      };
      init: (config: { version: string; sandbox?: boolean }) => Promise<void>;
      createPayment: (paymentData: PiPaymentData, callbacks: PiPaymentCallbacks) => void;
      getCurrentPayment?: () => Promise<PiPaymentDTO | null>;
      authenticate: (
        scopes: string[],
        onIncompletePaymentFound: (payment: unknown) => void,
      ) => Promise<PiAuthResult>;
      signIn?: (options: {
        clientId: string;
        redirectUri: string;
        scopes?: string[];
        state?: string;
      }) => void;
    };
  }
}
