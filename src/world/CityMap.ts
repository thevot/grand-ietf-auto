export type FacadeStyle =
  | 'ochre_brick'
  | 'terracotta'
  | 'steel_glass'
  | 'residential'
  | 'industrial'
  | 'neon_downtown'
  | 'coastal_white';

export interface DistrictZone {
  id: string;
  name: string;
  subtitle: string;
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
}

export interface BuildingSpec {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  floors: number;
  facadeStyle: FacadeStyle;
  label: string;
  sublabel?: string;
}

export interface InteractiveSpot {
  id: string;
  kind:
    | 'dns_kiosk'
    | 'cafe_418'
    | 'garage_503'
    | 'garage_shop'
    | 'proxy_wash'
    | 'courier_depot'
    | 'phone_booth'
    | 'coffee_machine'
    | 'home_127';
  x: number;
  y: number;
  label: string;
  prompt: string;
}

/** Spots you can use without leaving your car (garage repair, tuning shop, proxy wash, courier depot). */
export function spotWorksFromVehicle(kind: InteractiveSpot['kind']): boolean {
  return (
    kind === 'garage_503' ||
    kind === 'garage_shop' ||
    kind === 'proxy_wash' ||
    kind === 'courier_depot'
  );
}

export interface RampSpec {
  x: number;
  y: number;
  angleRad: number;
}

export interface TunnelSpec {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
}

export interface ParkedVehicleSpawn {
  vehicleId: string;
  x: number;
  y: number;
  angleRad: number;
}

export interface PropSpawn {
  kind: 'cone' | 'crate' | 'hydrant' | 'trash' | 'tree' | 'container' | 'umbrella';
  x: number;
  y: number;
  angleRad?: number;
}

export interface ScenicRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CityLayout {
  districts: readonly DistrictZone[];
  buildings: readonly BuildingSpec[];
  interactiveSpots: readonly InteractiveSpot[];
  ramps: readonly RampSpec[];
  tunnel: TunnelSpec;
  parkedVehicles: readonly ParkedVehicleSpawn[];
  props: readonly PropSpawn[];
  parkArea: ScenicRect;
  pondArea: ScenicRect;
  waterAreas: readonly ScenicRect[];
  sandAreas: readonly ScenicRect[];
  pierAreas: readonly ScenicRect[];
  industrialAreas: readonly ScenicRect[];
  playerStart: { x: number; y: number };
}

/**
 * Dry grassy perch for the RFC 1149 Courier Pigeon: just west of the Packet Park pond, inside the
 * Bird Mode waypoint ring (content/missions.json) so the objective is always reachable on foot.
 */
export const COURIER_PERCH = { x: 1745, y: 1935 } as const;

export const RFC_CITY_LAYOUT: CityLayout = {
  playerStart: { x: 700, y: 760 },
  parkArea: { x: 1525, y: 1445, w: 970, h: 1010 },
  pondArea: { x: 1840, y: 1810, w: 340, h: 280 },

  waterAreas: [
    // Continuous Open Ocean along the ENTIRE East coast (North to South horizon!)
    { x: 4390, y: 0, w: 810, h: 3900 },
    // Southern Open Ocean — BGP Cargo Harbor (SW)
    { x: 0, y: 3440, w: 1420, h: 460 },
    // Southern Open Ocean — Loopback Heights Cove (South-Center)
    { x: 1420, y: 3480, w: 1180, h: 420 },
    // Southern Open Ocean — SYN-ACK Beach & Lighthouse Bay (SE, seamlessly joining East Ocean)
    { x: 2600, y: 3240, w: 1790, h: 660 },
  ],

  sandAreas: [
    // Loopback Heights golden southern beach cove
    { x: 1420, y: 3320, w: 1180, h: 175 },
    // Wide golden SYN-ACK Beach & UDP Cove beachfront
    { x: 2600, y: 2645, w: 1800, h: 610 },
  ],

  pierAreas: [
    // Port 80 Main Commercial Pier jutting into open East Ocean
    { x: 4330, y: 520, w: 530, h: 120 },
    // Subsea Cable Landing Jetty
    { x: 4330, y: 1010, w: 410, h: 90 },
    // TLS Marina Boardwalk Pier
    { x: 4330, y: 1860, w: 510, h: 130 },
    // Packet Park wooden bridges crossing the duck/pigeon pond
    { x: 1965, y: 1790, w: 90, h: 320 },
    { x: 1820, y: 1910, w: 380, h: 80 },
    // BGP Cargo Port Container Pier jutting into SW Ocean
    { x: 560, y: 3400, w: 200, h: 320 },
    // Loopback Heights Fishing Jetty
    { x: 1960, y: 3440, w: 100, h: 290 },
    // SYN-ACK Beach Ping Pier jutting deep into Southern Ocean
    { x: 3140, y: 3060, w: 110, h: 580 },
    // Lighthouse Cove Pier (SE Ocean)
    { x: 4180, y: 2980, w: 110, h: 560 },
  ],

  industrialAreas: [
    // Transport District tarmac
    { x: 380, y: 1440, w: 940, h: 1020 },
    // BGP Cargo Port concrete quay extending to the SW ocean seawall
    { x: 0, y: 2630, w: 1420, h: 820 },
    // Port 80 Commercial Harbor waterfront wharf along the entire East coast
    { x: 3850, y: 0, w: 545, h: 2645 },
  ],

  districts: [
    {
      id: 'localhost',
      name: 'LOCALHOST',
      subtitle: '127.0.0.1 · Leafy Suburbs',
      x: 0,
      y: 0,
      w: 1420,
      h: 1340,
      color: '#4f8fc0',
    },
    {
      id: 'dns-square',
      name: 'DNS SQUARE',
      subtitle: 'Central Plaza · Name Resolution',
      x: 1420,
      y: 0,
      w: 1180,
      h: 1340,
      color: '#e7bf6d',
    },
    {
      id: 'downtown',
      name: 'DOWNTOWN CORE',
      subtitle: 'Neon Skyscrapers · High Traffic',
      x: 2600,
      y: 0,
      w: 1180,
      h: 1340,
      color: '#e05a7a',
    },
    {
      id: 'port-80',
      name: 'PORT 80 WATERFRONT',
      subtitle: 'Harbor Docks · Subsea Cables',
      x: 3780,
      y: 0,
      w: 1420,
      h: 2560,
      color: '#3ec6d6',
    },
    {
      id: 'transport',
      name: 'TRANSPORT DISTRICT',
      subtitle: '503 Garage · Speedway · Tunnel',
      x: 0,
      y: 1340,
      w: 1420,
      h: 1220,
      color: '#e67e22',
    },
    {
      id: 'packet-park',
      name: 'PACKET PARK',
      subtitle: 'Pond · Pigeons · 418 Café',
      x: 1420,
      y: 1340,
      w: 1180,
      h: 1220,
      color: '#69d18c',
    },
    {
      id: 'ietf-centre',
      name: 'IETF CAMPUS',
      subtitle: 'Standards HQ · Hackathon · Coffee',
      x: 2600,
      y: 1340,
      w: 1180,
      h: 1220,
      color: '#57d6e6',
    },
    {
      id: 'bgp-yard',
      name: 'BGP CONTAINER YARD',
      subtitle: 'Freight Docks · Drift Arena',
      x: 0,
      y: 2560,
      w: 1420,
      h: 1340,
      color: '#9aa5b1',
    },
    {
      id: 'loopback-heights',
      name: 'LOOPBACK HEIGHTS',
      subtitle: 'Old Town Brick · Alley Shortcuts',
      x: 1420,
      y: 2560,
      w: 1180,
      h: 1340,
      color: '#c99c47',
    },
    {
      id: 'syn-ack-beach',
      name: 'SYN-ACK BEACH',
      subtitle: 'Golden Sand · Ping Pier · Bay',
      x: 2600,
      y: 2560,
      w: 2600,
      h: 1340,
      color: '#f4d35e',
    },
  ],

  buildings: [
    // --- BLOCK (0,0): LOCALHOST ---
    {
      id: 'home-127',
      x: 610,
      y: 540,
      w: 300,
      h: 170,
      floors: 3,
      facadeStyle: 'ochre_brick',
      label: '127.0.0.1',
      sublabel: 'HOME SWEET LOOPBACK',
    },
    {
      id: 'localhost-apt-e',
      x: 1090,
      y: 540,
      w: 260,
      h: 180,
      floors: 4,
      facadeStyle: 'residential',
      label: '::1 FLATS',
      sublabel: 'IPv6 RESIDENCE',
    },
    {
      id: 'localhost-house-sw',
      x: 590,
      y: 1060,
      w: 260,
      h: 180,
      floors: 2,
      facadeStyle: 'residential',
      label: 'SUBNET ROW',
    },
    {
      id: 'localhost-house-se',
      x: 1100,
      y: 1060,
      w: 240,
      h: 170,
      floors: 3,
      facadeStyle: 'terracotta',
      label: 'NAT STUDIO',
    },

    // --- BLOCK (1,0): DNS SQUARE ---
    {
      id: 'motel-301',
      x: 1730,
      y: 490,
      w: 270,
      h: 150,
      floors: 4,
      facadeStyle: 'ochre_brick',
      label: '301 MOTEL',
      sublabel: 'MOVED PERMANENTLY →',
    },
    {
      id: 'registrar-tower',
      x: 2290,
      y: 490,
      w: 270,
      h: 150,
      floors: 6,
      facadeStyle: 'steel_glass',
      label: '.ORG TOWER',
      sublabel: 'ROOT ZONE',
    },
    {
      id: 'whois-hall',
      x: 1720,
      y: 1100,
      w: 250,
      h: 150,
      floors: 4,
      facadeStyle: 'terracotta',
      label: 'WHOIS ARCHIVE',
    },
    {
      id: 'cache-books',
      x: 2300,
      y: 1100,
      w: 260,
      h: 150,
      floors: 3,
      facadeStyle: 'ochre_brick',
      label: 'CACHE BOOKS',
      sublabel: 'TTL: 300s',
    },

    // --- BLOCK (2,0): DOWNTOWN CORE (Neon Skyscrapers up to 7 floors!) ---
    {
      id: 'diner-200',
      x: 2900,
      y: 500,
      w: 260,
      h: 165,
      floors: 4,
      facadeStyle: 'ochre_brick',
      label: '200 OK DINER',
      sublabel: 'EVERYTHING WORKS',
    },
    {
      id: 'port-443',
      x: 3450,
      y: 500,
      w: 250,
      h: 180,
      floors: 7,
      facadeStyle: 'neon_downtown',
      label: 'PORT 443 CLUB',
      sublabel: 'TLS 1.3 ONLY',
    },
    {
      id: 'store-404',
      x: 3190,
      y: 820,
      w: 210,
      h: 130,
      floors: 3,
      facadeStyle: 'terracotta',
      label: '404 STORE',
      sublabel: 'NOT FOUND?',
    },
    {
      id: 'last-resort-bar',
      x: 2900,
      y: 1090,
      w: 250,
      h: 160,
      floors: 5,
      facadeStyle: 'neon_downtown',
      label: 'LAST RESORT',
      sublabel: 'ROUTER BAR',
    },
    {
      id: 'proxy-mall',
      x: 3450,
      y: 1090,
      w: 260,
      h: 170,
      floors: 6,
      facadeStyle: 'steel_glass',
      label: 'PROXY PLAZA',
    },

    // --- BLOCK (3,0) & (3,1): PORT 80 WATERFRONT ---
    {
      id: 'port-80-terminal',
      x: 4100,
      y: 570,
      w: 260,
      h: 220,
      floors: 4,
      facadeStyle: 'coastal_white',
      label: 'PORT 80 DOCKS',
      sublabel: 'HTTP HARBOR',
    },
    {
      id: 'cable-station',
      x: 4100,
      y: 1050,
      w: 250,
      h: 190,
      floors: 3,
      facadeStyle: 'steel_glass',
      label: 'SUBSEA CABLE',
      sublabel: 'TRANSATLANTIC',
    },
    {
      id: 'tls-marina',
      x: 4100,
      y: 1680,
      w: 260,
      h: 200,
      floors: 4,
      facadeStyle: 'coastal_white',
      label: 'TLS MARINA',
      sublabel: 'SECURE HARBOR',
    },
    {
      id: 'tcp-lighthouse',
      x: 4100,
      y: 2220,
      w: 230,
      h: 180,
      floors: 5,
      facadeStyle: 'coastal_white',
      label: 'BEACON TOWER',
      sublabel: 'KEEP-ALIVE',
    },

    // --- BLOCK (0,1): TRANSPORT DISTRICT ---
    {
      id: 'garage-503',
      x: 590,
      y: 1580,
      w: 250,
      h: 150,
      floors: 3,
      facadeStyle: 'industrial',
      label: '503 GARAGE',
      sublabel: 'DRIVE-IN REPAIR',
    },
    {
      id: 'ttl-delivery',
      x: 1120,
      y: 1580,
      w: 250,
      h: 150,
      floors: 4,
      facadeStyle: 'industrial',
      label: 'TTL DELIVERY',
      sublabel: 'HOPS: 64',
    },
    {
      id: 'quic-motors',
      x: 590,
      y: 2300,
      w: 260,
      h: 150,
      floors: 4,
      facadeStyle: 'terracotta',
      label: 'QUIC MOTORS',
      sublabel: '0-RTT SHOWROOM',
    },
    {
      id: 'dev-null',
      x: 1120,
      y: 2300,
      w: 250,
      h: 150,
      floors: 3,
      facadeStyle: 'industrial',
      label: '/dev/null',
      sublabel: 'RECYCLING',
    },

    // --- BLOCK (1,1): PACKET PARK (Lakeside 418 Café) ---
    {
      id: 'cafe-418',
      x: 2330,
      y: 2310,
      w: 210,
      h: 140,
      floors: 2,
      facadeStyle: 'coastal_white',
      label: '418 CAFÉ',
      sublabel: 'TEA ONLY · RFC 2324',
    },

    // --- BLOCK (2,1): IETF CAMPUS ---
    {
      id: 'ietf-hall',
      x: 3190,
      y: 1640,
      w: 480,
      h: 210,
      floors: 6,
      facadeStyle: 'steel_glass',
      label: 'IETF CENTRE',
      sublabel: 'ROUGH CONSENSUS · RUNNING CODE',
    },
    {
      id: 'hackathon-lab',
      x: 2920,
      y: 2260,
      w: 260,
      h: 180,
      floors: 4,
      facadeStyle: 'neon_downtown',
      label: 'HACKATHON LAB',
      sublabel: 'OPEN STANDARDS',
    },
    {
      id: 'legacy-museum',
      x: 3460,
      y: 2260,
      w: 250,
      h: 180,
      floors: 4,
      facadeStyle: 'ochre_brick',
      label: 'LEGACY MUSEUM',
      sublabel: '56K & GOPHER',
    },

    // --- BLOCK (0,2): BGP CONTAINER YARD ---
    {
      id: 'bgp-exchange',
      x: 610,
      y: 2820,
      w: 310,
      h: 160,
      floors: 3,
      facadeStyle: 'industrial',
      label: 'BGP EXCHANGE',
      sublabel: 'AS 64512 FREIGHT',
    },
    {
      id: 'cloud-bunker',
      x: 1120,
      y: 3240,
      w: 260,
      h: 160,
      floors: 4,
      facadeStyle: 'industrial',
      label: 'CLOUD BUNKER',
      sublabel: '99.99% UPTIME',
    },

    // --- BLOCK (1,2): LOOPBACK HEIGHTS (Classic GTA 1 Brick Tenements overlooking South Cove!) ---
    {
      id: 'ipv4-terrace',
      x: 1740,
      y: 2820,
      w: 260,
      h: 155,
      floors: 5,
      facadeStyle: 'ochre_brick',
      label: 'IPv4 TERRACE',
      sublabel: 'CLASS C LOFTS',
    },
    {
      id: 'dhcp-towers',
      x: 2280,
      y: 2820,
      w: 260,
      h: 155,
      floors: 6,
      facadeStyle: 'terracotta',
      label: 'DHCP TOWERS',
      sublabel: 'LEASE: 24H',
    },
    {
      id: 'subnet-arcade',
      x: 1740,
      y: 3155,
      w: 260,
      h: 150,
      floors: 4,
      facadeStyle: 'neon_downtown',
      label: 'SUBNET ARCADE',
      sublabel: 'INSERT TOKEN',
    },
    {
      id: 'icmp-express',
      x: 2280,
      y: 3155,
      w: 260,
      h: 150,
      floors: 4,
      facadeStyle: 'ochre_brick',
      label: 'ICMP EXPRESS',
      sublabel: 'ECHO REPLY',
    },

    // --- BLOCK (2,2) & (3,2): SYN-ACK BEACHFRONT PAVILIONS ---
    {
      id: 'udp-beach-club',
      x: 4080,
      y: 2810,
      w: 280,
      h: 140,
      floors: 2,
      facadeStyle: 'coastal_white',
      label: 'UDP BEACH CLUB',
      sublabel: 'NO HANDSHAKES',
    },
  ],

  tunnel: {
    x: 850,
    y: 1950,
    w: 390,
    h: 162,
    label: 'RFC TUNNEL · 192.168.0.0/16',
  },

  interactiveSpots: [
    {
      id: 'spot-home',
      kind: 'home_127',
      x: 610,
      y: 660,
      label: '127.0.0.1 HOME',
      prompt: '[{interact}] REST AT 127.0.0.1 HOME',
    },
    {
      id: 'spot-dns',
      kind: 'dns_kiosk',
      x: 2010,
      y: 800,
      label: 'DNS KIOSK',
      prompt: '[{interact}] QUERY DNS KIOSK',
    },
    {
      id: 'spot-cafe-418',
      kind: 'cafe_418',
      x: 2330,
      y: 2210,
      label: '418 CAFÉ',
      prompt: '[{interact}] ORDER AT 418 CAFÉ',
    },
    {
      id: 'spot-garage-503',
      kind: 'garage_503',
      x: 590,
      y: 1715,
      label: '503 REPAIR BAY',
      prompt: '[{interact}] DRIVE-IN 200 OK REPAIR',
    },
    {
      id: 'spot-courier-depot',
      kind: 'courier_depot',
      x: 1120,
      y: 1690,
      label: 'COURIER',
      prompt: '[{interact}] TAKE A PACKET COURIER JOB',
    },
    {
      id: 'spot-garage-shop',
      kind: 'garage_shop',
      x: 700,
      y: 1700,
      label: 'TUNING SHOP',
      prompt: '[{interact}] OPEN 503 GARAGE TUNING SHOP',
    },
    {
      id: 'spot-proxy-wash',
      kind: 'proxy_wash',
      x: 3450,
      y: 1215,
      label: 'PROXY WASH',
      prompt: '[{interact}] PROXY WASH: HIDE YOUR WANTED LEVEL',
    },
    {
      id: 'spot-phone-home',
      kind: 'phone_booth',
      x: 800,
      y: 690,
      label: '56K HOME LINE',
      prompt: '[{interact}] PICK UP 56K PHONE BOOTH',
    },
    {
      id: 'spot-phone-downtown',
      kind: 'phone_booth',
      x: 2740,
      y: 780,
      label: '56K PHONE BOOTH',
      prompt: '[{interact}] PICK UP 56K PHONE BOOTH',
    },
    {
      id: 'spot-phone-dns',
      kind: 'phone_booth',
      x: 1840,
      y: 920,
      label: '56K PHONE BOOTH',
      prompt: '[{interact}] PICK UP 56K PHONE BOOTH',
    },
    {
      id: 'spot-phone-heights',
      kind: 'phone_booth',
      x: 2010,
      y: 2980,
      label: '56K PHONE BOOTH',
      prompt: '[{interact}] PICK UP 56K PHONE BOOTH',
    },
    {
      id: 'spot-coffee-ietf',
      kind: 'coffee_machine',
      x: 3190,
      y: 1800,
      label: 'COFFEE MACHINE',
      prompt: '[{interact}] USE IETF COFFEE MACHINE',
    },
  ],

  ramps: [
    { x: 1090, y: 1950, angleRad: 0 }, // East launch after RFC Tunnel
    { x: 440, y: 1950, angleRad: -Math.PI / 2 }, // Transport North launch
    { x: 3190, y: 1970, angleRad: 0 }, // IETF Campus East launch
    { x: 820, y: 3180, angleRad: 0 }, // BGP Container Yard Mega Jump
    { x: 4300, y: 800, angleRad: -Math.PI / 2 }, // Port 80 Waterfront jump
    { x: 3195, y: 2940, angleRad: Math.PI / 2 }, // SYN-ACK Beach Pier launch!
  ],

  parkedVehicles: [
    // Localhost home motor pool
    { vehicleId: 'tcp-classic', x: 610, y: 745, angleRad: Math.PI / 2 },
    { vehicleId: 'udp-buggy', x: 820, y: 745, angleRad: Math.PI / 2 },
    // Transport District & BGP Yard
    { vehicleId: 'quic-gt', x: 590, y: 2140, angleRad: 0 },
    { vehicleId: 'packet-van', x: 1120, y: 1730, angleRad: Math.PI / 2 },
    { vehicleId: 'packet-van', x: 620, y: 3040, angleRad: 0 },
    { vehicleId: 'udp-buggy', x: 960, y: 3180, angleRad: 0 },
    // Downtown, DNS Square & IETF
    { vehicleId: 'tcp-classic', x: 2900, y: 660, angleRad: 0 },
    { vehicleId: 'quic-gt', x: 3560, y: 820, angleRad: Math.PI / 2 },
    { vehicleId: 'udp-buggy', x: 2770, y: 1970, angleRad: 0 },
    { vehicleId: 'packet-van', x: 2010, y: 640, angleRad: 0 },
    // Port 80 Waterfront & SYN-ACK Beach
    { vehicleId: 'quic-gt', x: 4270, y: 800, angleRad: Math.PI / 2 },
    { vehicleId: 'udp-buggy', x: 2950, y: 2820, angleRad: 0 },
    { vehicleId: 'tcp-classic', x: 2010, y: 3020, angleRad: 0 },
  ],

  props: [
    // Hydrants at busy street corners
    { kind: 'hydrant', x: 375, y: 375 },
    { kind: 'hydrant', x: 1325, y: 1245 },
    { kind: 'hydrant', x: 1515, y: 1245 },
    { kind: 'hydrant', x: 2505, y: 375 },
    { kind: 'hydrant', x: 2695, y: 1245 },
    { kind: 'hydrant', x: 2695, y: 1435 },
    { kind: 'hydrant', x: 1325, y: 1435 },
    { kind: 'hydrant', x: 3685, y: 2465 },
    { kind: 'hydrant', x: 1515, y: 2655 },
    { kind: 'hydrant', x: 2505, y: 2465 },

    // Trash cans
    { kind: 'trash', x: 780, y: 630 },
    { kind: 'trash', x: 1920, y: 740 },
    { kind: 'trash', x: 2100, y: 860 },
    { kind: 'trash', x: 2770, y: 620 },
    { kind: 'trash', x: 3040, y: 1810 },
    { kind: 'trash', x: 2180, y: 2260 },
    { kind: 'trash', x: 4240, y: 1700 },
    { kind: 'trash', x: 2010, y: 2940 },

    // Cones
    { kind: 'cone', x: 810, y: 1820 },
    { kind: 'cone', x: 860, y: 1820 },
    { kind: 'cone', x: 910, y: 1820 },
    { kind: 'cone', x: 810, y: 2080 },
    { kind: 'cone', x: 860, y: 2080 },
    { kind: 'cone', x: 910, y: 2080 },
    { kind: 'cone', x: 1930, y: 580 },
    { kind: 'cone', x: 2010, y: 580 },
    { kind: 'cone', x: 2090, y: 580 },

    // Cardboard packet crates
    { kind: 'crate', x: 1250, y: 1700 },
    { kind: 'crate', x: 1278, y: 1700 },
    { kind: 'crate', x: 1264, y: 1672 },
    { kind: 'crate', x: 3030, y: 840 },
    { kind: 'crate', x: 3058, y: 840 },
    { kind: 'crate', x: 3340, y: 840 },
    { kind: 'crate', x: 4280, y: 1080 },
    { kind: 'crate', x: 4308, y: 1080 },

    // BGP Shipping Containers (Industrial SW yard + Port 80 Docks!)
    { kind: 'container', x: 520, y: 3180, angleRad: 0 },
    { kind: 'container', x: 520, y: 3250, angleRad: 0 },
    { kind: 'container', x: 520, y: 3360, angleRad: 0 },
    { kind: 'container', x: 1120, y: 2820, angleRad: Math.PI / 2 },
    { kind: 'container', x: 1190, y: 2820, angleRad: Math.PI / 2 },
    { kind: 'container', x: 4270, y: 1480, angleRad: Math.PI / 2 },

    // Colorful Beach Umbrellas on SYN-ACK Beach & Loopback Cove!
    { kind: 'umbrella', x: 1680, y: 3390 },
    { kind: 'umbrella', x: 2320, y: 3390 },
    { kind: 'umbrella', x: 2840, y: 2980 },
    { kind: 'umbrella', x: 2960, y: 3080 },
    { kind: 'umbrella', x: 3380, y: 2980 },
    { kind: 'umbrella', x: 3520, y: 3080 },
    { kind: 'umbrella', x: 3740, y: 3050 },
    { kind: 'umbrella', x: 4040, y: 3010 },

    // Lush trees across Localhost, Packet Park, IETF Campus & SYN-ACK Beach
    { kind: 'tree', x: 430, y: 480 },
    { kind: 'tree', x: 430, y: 840 },
    { kind: 'tree', x: 840, y: 940 },
    { kind: 'tree', x: 1620, y: 1550 },
    { kind: 'tree', x: 1790, y: 1610 },
    { kind: 'tree', x: 2330, y: 1580 },
    { kind: 'tree', x: 1630, y: 2290 },
    { kind: 'tree', x: 1850, y: 2340 },
    { kind: 'tree', x: 2240, y: 1770 },
    { kind: 'tree', x: 1690, y: 1960 },
    { kind: 'tree', x: 2770, y: 1770 },
    { kind: 'tree', x: 3590, y: 1770 },
    { kind: 'tree', x: 2820, y: 2740 },
    { kind: 'tree', x: 3540, y: 2740 },
    { kind: 'tree', x: 3820, y: 2750 },
    { kind: 'tree', x: 3960, y: 2750 },
  ],
};

export function findDistrictAt(x: number, y: number): DistrictZone {
  for (const d of RFC_CITY_LAYOUT.districts) {
    if (x >= d.x && x < d.x + d.w && y >= d.y && y < d.y + d.h) {
      return d;
    }
  }
  return RFC_CITY_LAYOUT.districts[0]!;
}

function pointInRect(x: number, y: number, r: ScenicRect): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

/**
 * Returns true if (x, y) is in open water (harbor bay or Packet Park pond)
 * and NOT supported by a wooden pier or bridge above the water.
 */
export function isPointInWater(x: number, y: number): boolean {
  // Piers and park wooden footbridges sit safely above the water
  for (const pier of RFC_CITY_LAYOUT.pierAreas) {
    if (pointInRect(x, y, pier)) return false;
  }
  if (pointInRect(x, y, RFC_CITY_LAYOUT.pondArea)) {
    return true;
  }
  for (const wat of RFC_CITY_LAYOUT.waterAreas) {
    if (pointInRect(x, y, wat)) return true;
  }
  return false;
}

export interface ShoreSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** What is left of [from, to] after removing [lo, hi]. */
function subtractSpan(from: number, to: number, lo: number, hi: number): [number, number][] {
  if (hi <= from || lo >= to) return [[from, to]];
  const left: [number, number][] = [];
  if (lo > from) left.push([from, lo]);
  if (hi < to) left.push([hi, to]);
  return left;
}

/**
 * Outline of the union of the water rectangles, i.e. only the stretches that face land. Edges where one
 * block of sea carries on into the next, and edges on the world border, are not shores and get no foam.
 */
export function computeShorelineSegments(
  rects: readonly ScenicRect[],
  world: { width: number; height: number },
): ShoreSegment[] {
  const segments: ShoreSegment[] = [];
  for (const r of rects) {
    const edges = [
      { horizontal: true, at: r.y, from: r.x, to: r.x + r.w, outward: -1 },
      { horizontal: true, at: r.y + r.h, from: r.x, to: r.x + r.w, outward: 1 },
      { horizontal: false, at: r.x, from: r.y, to: r.y + r.h, outward: -1 },
      { horizontal: false, at: r.x + r.w, from: r.y, to: r.y + r.h, outward: 1 },
    ];
    for (const e of edges) {
      if (e.at <= 0 || e.at >= (e.horizontal ? world.height : world.width)) continue;
      // Just past this edge: whatever water covers that side removes its stretch from the outline
      const beyond = e.at + e.outward * 0.5;
      let open: [number, number][] = [[e.from, e.to]];
      for (const o of rects) {
        if (o === r) continue;
        const [lo, hi, acrossLo, acrossHi] = e.horizontal
          ? [o.x, o.x + o.w, o.y, o.y + o.h]
          : [o.y, o.y + o.h, o.x, o.x + o.w];
        if (beyond < acrossLo || beyond > acrossHi) continue;
        open = open.flatMap(([a, b]) => subtractSpan(a, b, lo, hi));
      }
      for (const [a, b] of open) {
        segments.push(
          e.horizontal ? { x1: a, y1: e.at, x2: b, y2: e.at } : { x1: e.at, y1: a, x2: e.at, y2: b },
        );
      }
    }
  }
  return segments;
}

export type SurfaceType = 'road' | 'sand' | 'grass' | 'water';

/** Returns the ground surface type at (x, y) for terrain dust VFX and off-road traction. */
export function getSurfaceType(x: number, y: number): SurfaceType {
  if (isPointInWater(x, y)) return 'water';
  for (const pier of RFC_CITY_LAYOUT.pierAreas) {
    if (pointInRect(x, y, pier)) return 'road';
  }
  for (const sand of RFC_CITY_LAYOUT.sandAreas) {
    if (pointInRect(x, y, sand)) return 'sand';
  }
  if (pointInRect(x, y, RFC_CITY_LAYOUT.parkArea)) return 'grass';
  return 'road';
}
