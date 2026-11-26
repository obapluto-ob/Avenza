const API_URL = import.meta.env.VITE_API_URL || '/api';

export interface SurveyProfile {
  age: number;
  gender: 'male' | 'female';
  consented_at: string;
}

interface ApiResponse {
  success: boolean;
  message?: string;
  profile?: SurveyProfile | null;
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const response = await fetch(`${API_URL}${endpoint}`, {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...options.headers
    }
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.message || 'Survey profile request failed.');
  }

  return data as T;
}

export function getSurveyProfile() {
  return request<ApiResponse>('/survey-profile');
}

export function saveSurveyProfile(profile: {
  age: number;
  gender: 'male' | 'female';
  consent: true;
}) {
  return request<ApiResponse>('/survey-profile', {
    method: 'PUT',
    body: JSON.stringify(profile)
  });
}

export function deleteSurveyProfile() {
  return request<ApiResponse>('/survey-profile', {
    method: 'DELETE'
  });
}