const MYPINIO_BASE_URL = 'https://publishers.mypinio.com';

export interface MyPinioProfile {
  age: number;
  gender: 'male' | 'female';
}

export interface MyPinioSurveyRequest {
  panelistId: string;
  profileDetails: MyPinioProfile;
  country?: string;
  locale?: string;
  surveyId?: string;
  subId1?: string;
}

export interface MyPinioSurvey {
  surveyId: string;
  entryLink: string;
  cpi?: number;
  loi?: number;
  ir?: number;
  category?: string;
  userRewardAmount?: number;
}

export interface MyPinioSurveyResponse {
  requestStatus?: string;
  hasSurveys?: boolean;
  hasPartlyQuestions?: boolean;
  surveyCount?: number;
  rewardUnitName?: string;
  surveys?: MyPinioSurvey[];
  partlySurveys?: MyPinioSurvey[];
  message?: string;
  reason?: string;
  warnings?: Array<{
    code: string;
    message: string;
  }>;
  [key: string]: unknown;
}

export async function fetchMyPinioSurveys(
  request: MyPinioSurveyRequest
): Promise<MyPinioSurveyResponse> {
  const apiKey = process.env.MYPINIO_API_KEY;
  const appId = process.env.MYPINIO_APP_ID;

  if (!apiKey || !appId) {
    throw new Error('MyPinio integration is not configured.');
  }

  if (!request.panelistId) {
    throw new Error('Panelist ID is required.');
  }

  if (
    !Number.isInteger(request.profileDetails.age) ||
    request.profileDetails.age < 0 ||
    request.profileDetails.age > 130
  ) {
    throw new Error('Invalid survey profile age.');
  }

  if (!['male', 'female'].includes(request.profileDetails.gender)) {
    throw new Error('Invalid survey profile gender.');
  }

  if (request.surveyId && !request.subId1) {
    throw new Error('Session tracking ID is required.');
  }

  const response = await fetch(
    `${MYPINIO_BASE_URL}/api/v1/publishers/surveys`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({
        appId,
        panelistId: request.panelistId,
        country: request.country ?? 'KE',
        locale: request.locale ?? 'en-KE',
        profileDetails: request.profileDetails,
        ...(request.surveyId ? { surveyId: request.surveyId } : {}),
        ...(request.subId1 ? { subId1: request.subId1 } : {})
      }),
      signal: AbortSignal.timeout(15000)
    }
  );

  if (!response.ok) {
    console.error('MyPinio API request failed:', response.status);

    throw new Error(
      `MyPinio request failed with status ${response.status}.`
    );
  }

  const data: unknown = await response.json();

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Invalid response received from MyPinio.');
  }

  return data as MyPinioSurveyResponse;
}