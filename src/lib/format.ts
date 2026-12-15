export const formatRM = (amount: number) =>
  `RM ${Math.round(amount || 0).toLocaleString('en-MY')}`;

export function maskNRIC(nric: string) {
  const d = (nric || '').replace(/\D/g, '');
  return d.length < 12 ? nric : `${d.slice(0, 6)}-••-••${d.slice(10, 12)}`;
}

export const maskMobile = (m?: string) => {
  const d = (m || '').replace(/\D/g, '');
  return d.length > 4 ? `${d.slice(0, 3)}•••${d.slice(-4)}` : m || '';
};

export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === 'true';
