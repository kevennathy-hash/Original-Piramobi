import type { GeoPointData, RideStatus, TariffSettings } from '../types';

export const ADMIN_EMAIL = 'topjogosc@gmail.com';

export const DEFAULT_TARIFF_SETTINGS: TariffSettings = {
  baseFare: 6.0,
  pricePerKm: 2.5,
  minimumFare: 12.0,
  currency: 'BRL',
  searchRadius: 20,
  requestExpirationSeconds: 60,
};

export const DEFAULT_CITY_COORDS = {
  lat: -3.7267,
  lng: -44.2225,
};

export const PIRAPEMAS_ORIGIN_POINTS: GeoPointData[] = [
  { address: 'Centro, Pirapemas - MA', lat: -3.7267, lng: -44.2225 },
  { address: 'Praça da Matriz, Pirapemas - MA', lat: -3.7274, lng: -44.2218 },
  { address: 'Terminal Rodoviário, Pirapemas - MA', lat: -3.7295, lng: -44.2192 },
  { address: 'Hospital Municipal, Pirapemas - MA', lat: -3.7248, lng: -44.2241 },
];

export const MARANHAO_DESTINATIONS: GeoPointData[] = [
  { address: 'Centro, Pirapemas - MA', lat: -3.7267, lng: -44.2225 },
  { address: 'Cantanhede - MA', lat: -3.6336, lng: -44.3769 },
  { address: 'Coroatá - MA', lat: -4.1306, lng: -44.1242 },
  { address: 'Miranda do Norte - MA', lat: -3.5681, lng: -44.5856 },
  { address: 'Itapecuru Mirim - MA', lat: -3.3939, lng: -44.3586 },
  { address: 'Matões do Norte - MA', lat: -3.6275, lng: -44.5525 },
  { address: 'São Mateus do Maranhão - MA', lat: -4.0419, lng: -44.4744 },
  { address: 'São Luís - MA (Capital)', lat: -2.5307, lng: -44.3068 },
  { address: 'Codó - MA', lat: -4.4553, lng: -43.8856 },
  { address: 'Timbiras - MA', lat: -4.2547, lng: -43.9403 },
  { address: 'Peritoró - MA', lat: -4.3831, lng: -44.3333 },
  { address: 'Vargem Grande - MA', lat: -3.5431, lng: -43.9158 },
  { address: 'Chapadinha - MA', lat: -3.7419, lng: -43.3603 },
  { address: 'Bacabal - MA', lat: -4.225, lng: -44.78 },
  { address: 'Santa Inês - MA', lat: -3.6667, lng: -45.38 },
  { address: 'Caxias - MA', lat: -4.8589, lng: -43.3561 },
  { address: 'Timon - MA', lat: -5.0942, lng: -42.8367 },
  { address: 'Imperatriz - MA', lat: -5.5264, lng: -47.4917 },
  { address: 'Barreirinhas - MA', lat: -2.7469, lng: -42.8264 },
  { address: 'Balsas - MA', lat: -7.5325, lng: -46.0356 },
];

export const RIDE_STATUS_LABELS: Record<RideStatus, string> = {
  requested: 'Solicitada',
  searching_driver: 'Procurando motorista',
  accepted: 'Motorista aceitou',
  driver_arriving: 'Motorista a caminho',
  driver_arrived: 'Motorista chegou ao local',
  in_progress: 'Corrida em andamento',
  completed: 'Corrida finalizada',
  cancelled: 'Corrida cancelada',
  expired: 'Solicitação expirada',
};

export const RIDE_STATUS_DESCRIPTIONS: Record<RideStatus, string> = {
  requested: 'Sua solicitação foi registrada em Pirapemas - MA.',
  searching_driver: 'Avisando motoristas disponíveis em Pirapemas - MA.',
  accepted: 'Um motorista de Pirapemas - MA aceitou sua corrida com exclusividade.',
  driver_arriving: 'O motorista está se deslocando até o ponto de embarque.',
  driver_arrived: 'O motorista aguarda você no local de partida.',
  in_progress: 'Boa viagem! Você está a caminho do seu destino no Maranhão.',
  completed: 'Viagem concluída. Realize o pagamento direto ao motorista.',
  cancelled: 'Esta corrida foi encerrada antes da conclusão.',
  expired: 'Nenhum motorista aceitou dentro do tempo limite.',
};

export const PASSENGER_CANCEL_REASONS = [
  'Mudei de ideia / não preciso mais da corrida',
  'Tempo de espera acima do esperado',
  'Endereço de origem ou destino incorreto',
  'Outro motivo',
];

export const DRIVER_CANCEL_REASONS = [
  'Passageiro não compareceu ao embarque',
  'Imprevisto mecânico ou trânsito bloqueado',
  'Local de embarque sem acesso seguro',
  'Outro motivo',
];

export const BETA_COMPLIANCE_NOTICE =
  'Versão Beta: o envio da CNH não é obrigatório nesta etapa de testes. Os dados e documentos exigidos pela legislação local deverão ser regularizados antes da operação comercial.';
