import type { GeoPointData, RideStatus, TariffSettings, VehicleCategory } from '../types';

export const BRAND_ASSETS = {
  appIcon: '/src/assets/images/piramobi_app_icon_1795139417942.jpg',
  heroBanner: '/src/assets/images/piramobi_hero_banner_1795139419000.jpg',
};

export const ADMIN_EMAIL = 'topjogosc@gmail.com';
export const SUPPORT_EMAIL = 'suporte@piramobi.app';

export const DRIVER_OPERATING_CITY = 'Pirapemas - MA';

export const VEHICLE_CATEGORY_LABELS: Record<VehicleCategory, string> = {
  car: 'Carro',
  moto: 'Moto (Mototáxi)',
  van: 'Van (15 lugares)',
};

export interface RegionalIntercityTariff {
  id: string;
  label: string;
  lat: number;
  lng: number;
  aliases: string[];
  car1Passenger: number;
  car4Passengers?: number;
  motoFare: number;
}

export const DEFAULT_TARIFF_SETTINGS: TariffSettings = {
  baseFare: 7.0,
  pricePerKm: 2.75,
  pricePerMinute: 0.45,
  extraPassengerFeePercent: 10,
  minimumFare: 12.0,
  motoBaseFare: 4.5,
  motoPricePerKm: 1.6,
  motoPricePerMinute: 0.25,
  motoMinimumFare: 8.0,
  currency: 'BRL',
  searchRadius: 25,
  requestExpirationSeconds: 120,
  proximityAlertMeters: 500,
  arrivalRadiusMeters: 100,
  maxGpsAccuracyMeters: 100,
  distantUpdateIntervalSeconds: 18,
  nearUpdateIntervalSeconds: 6,
  inProgressUpdateIntervalSeconds: 15,
  minDisplacementMeters: 25,
  arrivalConsecutiveReadings: 2,
  staleLocationThresholdSeconds: 45,
  maxPlausibleSpeedMps: 45,
  commissionPercent: 10,
  companyPixReceiverName: 'PiraMobi Mobilidade Urbana',
  companyPixKey: 'financeiro@piramobi.app',
  maintenanceMode: false,
  maintenanceMessage:
    'O PiraMobi está passando por uma manutenção e atualização neste momento para melhorar sua experiência. Voltaremos em instantes!',
};

/**
 * Valores regionais de referência praticados pelos motoristas de Pirapemas - MA
 * (Carro 1 pessoa, lotação 4 pessoas quando informada e Mototáxi proporcional).
 */
export const REGIONAL_INTERCITY_TARIFFS: RegionalIntercityTariff[] = [
  {
    id: 'cantanhede',
    label: 'Cantanhede - MA',
    lat: -3.6336,
    lng: -44.3769,
    aliases: ['cantanhede', 'catanhede'],
    car1Passenger: 120,
    motoFare: 70,
  },
  {
    id: 'matoes_do_norte',
    label: 'Matões do Norte - MA',
    lat: -3.6275,
    lng: -44.5522,
    aliases: ['matoes do norte', 'matoes'],
    car1Passenger: 150,
    motoFare: 85,
  },
  {
    id: 'miranda_do_norte',
    label: 'Miranda do Norte - MA',
    lat: -3.5689,
    lng: -44.5858,
    aliases: ['miranda do norte', 'miranda'],
    car1Passenger: 200,
    motoFare: 115,
  },
  {
    id: 'itapecuru_mirim',
    label: 'Itapecuru Mirim - MA',
    lat: -3.3931,
    lng: -44.3589,
    aliases: ['itapecuru mirim', 'itapecuru'],
    car1Passenger: 300,
    car4Passengers: 400, // R$ 100,00 cada passagem
    motoFare: 170,
  },
  {
    id: 'sao_mateus',
    label: 'São Mateus do Maranhão - MA',
    lat: -4.0414,
    lng: -44.4767,
    aliases: ['sao mateus do maranhao', 'sao matheus do maranhao', 'sao mateus', 'sao matheus'],
    car1Passenger: 300,
    motoFare: 170,
  },
  {
    id: 'coroata',
    label: 'Coroatá - MA',
    lat: -4.1297,
    lng: -44.1244,
    aliases: ['coroata'],
    car1Passenger: 300,
    motoFare: 170,
  },
  {
    id: 'arari',
    label: 'Arari - MA',
    lat: -3.4536,
    lng: -44.7797,
    aliases: ['arari'],
    car1Passenger: 300,
    motoFare: 170,
  },
  {
    id: 'sao_luis',
    label: 'São Luís - MA (Capital)',
    lat: -2.5307,
    lng: -44.3068,
    aliases: ['sao luis'],
    car1Passenger: 500,
    car4Passengers: 640, // R$ 160,00 cada passagem
    motoFare: 280,
  },
];

export const DEFAULT_CITY_CENTER = {
  lat: -3.7267,
  lng: -44.2225,
  label: 'Pirapemas - MA',
};

/**
 * Pontos de embarque frequentes em Pirapemas - MA (base exclusiva dos motoristas).
 */
export const PIRAPEMAS_ORIGIN_POINTS: GeoPointData[] = [
  {
    address: 'Centro / Praça da Matriz, Pirapemas - MA',
    lat: -3.7267,
    lng: -44.2225,
  },
  {
    address: 'Terminal Rodoviário de Pirapemas - MA',
    lat: -3.7248,
    lng: -44.2201,
  },
  {
    address: 'Prefeitura Municipal de Pirapemas - MA',
    lat: -3.7274,
    lng: -44.2238,
  },
  {
    address: 'Hospital Municipal de Pirapemas - MA',
    lat: -3.7291,
    lng: -44.2252,
  },
  {
    address: 'Entrada da Cidade (MA-332), Pirapemas - MA',
    lat: -3.7195,
    lng: -44.2178,
  },
];

/**
 * Cidades de destino no Estado do Maranhão (MA) com coordenadas reais para estimativa de distância sem API paga.
 */
export const MARANHAO_DESTINATIONS: GeoPointData[] = [
  { address: 'Centro, Pirapemas - MA', lat: -3.7267, lng: -44.2225 },
  { address: 'Cantanhede - MA', lat: -3.6336, lng: -44.3769 },
  { address: 'Coroatá - MA', lat: -4.1297, lng: -44.1244 },
  { address: 'Miranda do Norte - MA', lat: -3.5689, lng: -44.5858 },
  { address: 'Itapecuru Mirim - MA', lat: -3.3931, lng: -44.3589 },
  { address: 'Matões do Norte - MA', lat: -3.6275, lng: -44.5522 },
  { address: 'Vargem Grande - MA', lat: -3.5436, lng: -43.9164 },
  { address: 'São Mateus do Maranhão - MA', lat: -4.0414, lng: -44.4767 },
  { address: 'Nina Rodrigues - MA', lat: -3.4658, lng: -43.9044 },
  { address: 'Presidente Vargas - MA', lat: -3.4106, lng: -44.0189 },
  { address: 'Peritoró - MA', lat: -4.3831, lng: -44.3336 },
  { address: 'Timbiras - MA', lat: -4.2553, lng: -43.9408 },
  { address: 'Codó - MA', lat: -4.4553, lng: -43.8856 },
  { address: 'Alto Alegre do Maranhão - MA', lat: -4.2131, lng: -44.4447 },
  { address: 'Bacabal - MA', lat: -4.2253, lng: -44.7800 },
  { address: 'Santa Rita - MA', lat: -3.1436, lng: -44.3258 },
  { address: 'Rosário - MA', lat: -2.9347, lng: -44.2353 },
  { address: 'Anajatuba - MA', lat: -3.2644, lng: -44.6197 },
  { address: 'Arari - MA', lat: -3.4536, lng: -44.7797 },
  { address: 'Vitória do Mearim - MA', lat: -3.4622, lng: -44.8706 },
  { address: 'São Luís - MA (Capital)', lat: -2.5307, lng: -44.3068 },
  { address: 'São José de Ribamar - MA', lat: -2.5619, lng: -44.0542 },
  { address: 'Paço do Lumiar - MA', lat: -2.5319, lng: -44.1017 },
  { address: 'Raposa - MA', lat: -2.4239, lng: -44.0972 },
  { address: 'Chapadinha - MA', lat: -3.7417, lng: -43.3603 },
  { address: 'Urbano Santos - MA', lat: -3.2078, lng: -43.4036 },
  { address: 'Barreirinhas - MA', lat: -2.7469, lng: -42.8264 },
  { address: 'Tutóia - MA', lat: -2.7619, lng: -42.2744 },
  { address: 'Caxias - MA', lat: -4.8589, lng: -43.3561 },
  { address: 'Timon - MA', lat: -5.0942, lng: -42.8367 },
  { address: 'Coelho Neto - MA', lat: -4.2567, lng: -43.0128 },
  { address: 'Pedreiras - MA', lat: -4.5736, lng: -44.5972 },
  { address: 'Trizidela do Vale - MA', lat: -4.5858, lng: -44.6147 },
  { address: 'Lima Campos - MA', lat: -4.5208, lng: -44.4675 },
  { address: 'Presidente Dutra - MA', lat: -5.2900, lng: -44.4900 },
  { address: 'Dom Pedro - MA', lat: -5.0328, lng: -44.4386 },
  { address: 'Barra do Corda - MA', lat: -5.5058, lng: -45.2433 },
  { address: 'Santa Inês - MA', lat: -3.6667, lng: -45.3800 },
  { address: 'Pindaré-Mirim - MA', lat: -3.6083, lng: -45.3433 },
  { address: 'Viana - MA', lat: -3.2203, lng: -45.0036 },
  { address: 'Pinheiro - MA', lat: -2.5211, lng: -45.0828 },
  { address: 'Zé Doca - MA', lat: -3.2756, lng: -45.6542 },
  { address: 'Santa Luzia - MA', lat: -3.9669, lng: -45.6589 },
  { address: 'Buriticupu - MA', lat: -4.3458, lng: -46.4008 },
  { address: 'Açailândia - MA', lat: -4.9472, lng: -47.5047 },
  { address: 'Imperatriz - MA', lat: -5.5264, lng: -47.4917 },
  { address: 'Grajaú - MA', lat: -5.8194, lng: -46.1386 },
  { address: 'São João dos Patos - MA', lat: -6.4950, lng: -43.7022 },
  { address: 'Colinas - MA', lat: -6.0258, lng: -44.2492 },
  { address: 'Balsas - MA', lat: -7.5325, lng: -46.0356 },
  { address: 'Carolina - MA', lat: -7.3328, lng: -47.4694 },
];

export const RIDE_STATUS_LABELS: Record<RideStatus, string> = {
  requested: 'Solicitada',
  searching_driver: 'Procurando motorista',
  accepted: 'Corrida aceita',
  driver_en_route: 'Motorista a caminho',
  driver_arriving: 'Motorista a caminho',
  driver_nearby: 'Motorista próximo!',
  driver_arrived: 'Motorista no local',
  in_progress: 'Em andamento',
  completed: 'Corrida concluída',
  cancelled: 'Cancelada',
  expired: 'Expirada',
};

export const RIDE_STATUS_DESCRIPTIONS: Record<RideStatus, string> = {
  requested: 'Solicitação registrada no sistema.',
  searching_driver: 'Aguardando um motorista de Pirapemas - MA aceitar sua corrida.',
  accepted: 'Sua corrida foi aceita! Seu motorista está a caminho do local de embarque.',
  driver_en_route: 'Seu motorista está a caminho do local de embarque.',
  driver_arriving: 'Seu motorista está a caminho do local de embarque.',
  driver_nearby: 'Seu motorista está chegando. Fique atento ao local de embarque.',
  driver_arrived: 'Seu motorista chegou ao local de embarque.',
  in_progress: 'Boa viagem! Você está a caminho do seu destino.',
  completed: 'Corrida concluída!',
  cancelled: 'Esta corrida foi cancelada.',
  expired: 'Cancelada automaticamente: nenhum motorista aceitou dentro de 2 minutos.',
};

export const DRIVER_CANCEL_REASONS = [
  'Passageiro não compareceu ao local de embarque',
  'Endereço de embarque inacessível ou bloqueado',
  'Imprevisto mecânico ou na rodovia',
  'Solicitação do próprio passageiro',
];

export const PASSENGER_CANCEL_REASONS = [
  'Tempo de espera acima do esperado',
  'Mudei de plano / não preciso mais da corrida',
  'Endereço ou cidade de destino incorreto',
  'Solicitei por engano',
];

export const BETA_COMPLIANCE_NOTICE =
  'Operação exclusiva para motoristas de Pirapemas - MA, atendendo corridas locais e para todas as cidades do Maranhão. Nesta versão beta, o cadastro de CNH não é obrigatório; todos os documentos exigidos pela legislação deverão ser regularizados antes da operação comercial.';
