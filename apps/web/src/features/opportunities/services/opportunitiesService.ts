const API_URL = import.meta.env.VITE_API_URL || '/api';

export interface SurveyOpportunity {
  id: string;
  title: string;
  category: string | null;
  estimatedMinutes: number | null;
  rewardAmount: number;
  rewardUnit: string;
  cpiUsd?: number;
  surveyCountry?: string;
  userCountry?: string;
  eligible?: boolean;
}

interface OffersResponse {
  success: boolean;
  offers?: SurveyOpportunity[];
  message?: string;
}

interface StartSurveyResponse {
  success: boolean;
  sessionId?: string;
  entryLink?: string;
  message?: string;
}

export async function getSurveyOpportunities(): Promise<SurveyOpportunity[]> {
  const response = await fetch(`${API_URL}/mypinio/offers`, {
    method: 'GET',
    credentials: 'include',
    headers: { Accept: 'application/json' }
  });

  const data: OffersResponse = await response.json();

  if (response.status === 403) {
    // Survey profile not set up yet
    throw Object.assign(
      new Error(data.message || 'Complete your survey profile first.'),
      { code: 'NO_PROFILE' }
    );
  }

  if (!response.ok || !data.success) {
    throw new Error(data.message || 'Unable to load opportunities.');
  }

  return data.offers ?? [];
}

export async function startSurvey(offerId: string): Promise<StartSurveyResponse> {
  const response = await fetch(
    `${API_URL}/mypinio/offers/${encodeURIComponent(offerId)}/start`,
    {
      method: 'POST',
      credentials: 'include',
      headers: { Accept: 'application/json' }
    }
  );

  const data = await response.json() as StartSurveyResponse & { code?: string; surveyCountry?: string; userCountry?: string };

  if (data.code === 'not_eligible') {
    const err = Object.assign(
      new Error(data.message || 'Not eligible for this survey.'),
      { code: 'not_eligible', surveyCountry: data.surveyCountry, userCountry: data.userCountry }
    );
    throw err;
  }

  if (!response.ok || !data.success || !data.entryLink) {
    throw new Error(data.message || 'Unable to start this survey.');
  }

  return data;
}
