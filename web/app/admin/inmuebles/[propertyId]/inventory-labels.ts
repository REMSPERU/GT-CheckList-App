export const names: Record<string, string> = {
  FACO: 'Fan coils',
  SP: 'Splits',
  AUTO: 'Autocontenidos',
  UMA: 'Manejadoras de aire',
  CHAG: 'Chillers de agua',
  CHAI: 'Chillers de aire',
  BACHP: 'Bombas primarias de chiller',
  BACHS: 'Bombas secundarias de chiller',
  BACHC: 'Bombas de condensación de chiller',
  TOECH: 'Torres de enfriamiento de chiller',
  AGU: 'Ablandadores de agua',
  BADP: 'Bombas primarias de data center',
  BADC: 'Bombas de condensación de data center',
  TOEDC: 'Torres de enfriamiento de data center',
  'SPL-CND': 'Condensador',
  'SPL-EVP': 'Evaporador',
};

// Agrupación de consulta pendiente de validar con GT.
export const hvacFamilies = [
  {
    name: 'Bombas de climatización',
    codes: ['BACHP', 'BACHS', 'BACHC', 'BADP', 'BADC'],
  },
  { name: 'Chillers', codes: ['CHAG', 'CHAI'] },
  { name: 'Torres de enfriamiento', codes: ['TOECH', 'TOEDC'] },
];
