// =========================================================
// OFFERWALL.GG INTEGRATION TYPES
// =========================================================

export interface OfferwallPostbackParams {
  userId: string;
  transactionId: string;
  offerId: string;
  offerName: string;
  goalId: string;
  currencyAmount: string;
  currencyName: string;
  payoutUsd: string;
  status: string;
  test: string;
  timestamp: string;
  signature: string;
}

export interface OfferwallConversion {
  transactionId: string;
  userId: string;
  offerId: string;
  offerName: string;
  goalId: string;
  currencyAmount: number;
  currencyName: string;
  payoutUsd: number;
  status: 'credited' | 'reversed';
  test: boolean;
  timestamp: number;
}

export interface OfferwallConversionResponse {
  data?: OfferwallConversion;
  error?: string;
}

export interface OfferwallOffer {
  offerId: string;
  offerName: string;
  description?: string;
  imageUrl?: string;
  currencyAmount: number;
  currencyName: string;
  payoutUsd: number;
  categories?: string[];
  platforms?: string[];
  countries?: string[];
  requirements?: string;
  offerUrl: string;
}

export interface OfferwallOffersResponse {
  offers?: OfferwallOffer[];
  error?: string;
}

export type OfferwallPostbackStatus = 'credited' | 'reversed';
