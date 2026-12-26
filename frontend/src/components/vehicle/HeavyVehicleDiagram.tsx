import React, { useState } from 'react';
import clsx from 'clsx';
import { ZONE_BY_ID } from './vehicleZonesConfig';
import { COLOR_DANIO } from './VehicleDiagram';

/**
 * Diagrama de vehículos pesados (tracto, bus y camión de cabina chata), mismo estilo que el del auto:
 * cada forma es una zona que se toca para ver sus piezas.
 */

type Tipo = 'TRACTO' | 'BUS' | 'CAMION' | 'VAN';

interface Props {
  tipo: Tipo;
  selectedZones: string[];
  onZoneClick: (zoneId: string) => void;
  activeZone?: string | null;
  selectedSubcomponents?: { zonaId: string }[];
  colores?: Record<string, string>;
}

interface Vista {
  id: string;
  label: string;
  zonas: string[];
  Svg: React.FC<DibujoProps>;
}

interface DibujoProps {
  z: (zoneId: string, variante?: 'claro' | 'oscuro' | 'vidrio' | 'luz' | 'stop') => React.SVGProps<SVGPathElement>;
  etiqueta: (zoneId: string, x: number, y: number, texto: string) => React.ReactNode;
}

const NP = { pointerEvents: 'none' as const };

// ───────────────────────────── Defs comunes ─────────────────────────────
const Defs = () => (
  <defs>
    <filter id="hv-glow-active" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="3" result="b" />
      <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
    </filter>
    <linearGradient id="hv-sombra" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stopColor="#0c486c" stopOpacity="0.18" />
      <stop offset="1" stopColor="#0c486c" stopOpacity="0" />
    </linearGradient>
  </defs>
);

const Suelo = ({ x1, x2, y }: { x1: number; x2: number; y: number }) => (
  <ellipse cx={(x1 + x2) / 2} cy={y + 4} rx={(x2 - x1) / 2} ry="7" fill="url(#hv-sombra)" style={NP} />
);

const Rueda = ({ cx, cy, r, z }: { cx: number; cy: number; r: number; z: DibujoProps['z'] }) => (
  <g>
    <circle cx={cx} cy={cy} r={r} {...(z('__rueda', 'oscuro') as any)} />
    <circle cx={cx} cy={cy} r={r * 0.55} fill="#e2e8f0" stroke="#94a3b8" strokeWidth="1.5" style={NP} />
    <circle cx={cx} cy={cy} r={r * 0.18} fill="#94a3b8" style={NP} />
  </g>
);

// ─────────────────────────────── TRACTO ───────────────────────────────
const TractoLateral: React.FC<DibujoProps & { lado?: 'izq' | 'der' }> = ({ z, etiqueta, lado = 'izq' }) => {
  const espejo = lado === 'der';
  const fx = (x: number) => (espejo ? 640 - x : x);
  const rueda = (cx: number) => <Rueda key={cx} cx={cx} cy={236} r={27} z={(id, v) => z(id === '__rueda' ? 'tr-ruedas' : id, v)} />;
  return (
    <svg viewBox="0 0 640 290" className="w-full max-w-[560px]">
      <Defs />
      <Suelo x1={30} x2={610} y={262} />
      <g transform={espejo ? 'translate(640 0) scale(-1 1)' : undefined}>
      {/* Chasis y quinta rueda */}
      <path d="M 62 204 L 598 204 L 598 218 L 62 218 Z" {...z('tr-chasis', 'oscuro')} />
      <path d="M 452 190 L 532 190 L 536 204 L 448 204 Z" {...z('tr-chasis', 'oscuro')} />
      {/* Dormitorio */}
      <path d="M 300 44 L 372 44 L 372 204 L 300 204 Z" {...z('tr-dormitorio')} />
      <rect x="312" y="150" width="48" height="40" rx="4" fill="none" stroke="#94a3b8" strokeDasharray="3 3" style={NP} />
      {/* Cabina + deflector */}
      <path d="M 178 204 L 178 112 L 196 52 Q 200 44 212 44 L 300 44 L 300 204 Z" {...z('tr-cabina')} />
      <path d="M 212 44 L 232 16 Q 236 12 244 12 L 372 10 L 372 44 Z" {...z('tr-cabina')} />
      {/* Puerta */}
      <path d="M 210 96 L 284 96 L 284 198 L 210 198 Z" {...z('tr-puertas')} />
      <path d="M 216 102 L 278 102 L 278 140 L 216 140 Z" fill="#bfe3f8" stroke="#7fc4ec" style={NP} />
      <rect x="264" y="150" width="12" height="4" rx="2" fill="#94a3b8" style={NP} />
      {/* Parabrisas (canto) */}
      <path d="M 182 110 L 198 54 L 210 54 L 194 110 Z" {...z('tr-vidrios', 'vidrio')} />
      {/* Capó / trompa */}
      <path d="M 40 204 L 44 162 Q 48 142 82 138 L 178 130 L 178 204 Z" {...z('tr-capo')} />
      <path d="M 50 150 L 50 196" stroke="#94a3b8" strokeWidth="2" style={NP} />
      <path d="M 56 148 L 56 196" stroke="#94a3b8" strokeWidth="2" style={NP} />
      {/* Guardafango delantero y lodera trasera */}
      <path d="M 70 204 A 44 44 0 0 1 152 204 L 142 204 A 34 34 0 0 0 80 204 Z" {...z('tr-guardafangos')} />
      <path d="M 545 208 L 556 208 L 556 252 L 545 252 Z" {...z('tr-guardafangos', 'oscuro')} />
      {/* Faro */}
      <path d="M 44 166 L 62 166 L 62 182 L 44 182 Z" {...z('tr-luces-del', 'luz')} />
      {/* Parachoque */}
      <path d="M 26 196 L 62 196 L 64 226 L 30 226 Q 24 224 24 216 Z" {...z('tr-parachoque')} />
      {/* Espejo */}
      <path d="M 180 88 L 166 84" stroke="#64748b" strokeWidth="3" style={NP} />
      <path d="M 154 70 L 168 70 L 168 104 L 154 104 Z" {...z('tr-espejos')} />
      {/* Tanque de combustible y chimenea */}
      <path d="M 196 208 L 300 208 Q 308 208 308 222 Q 308 236 300 236 L 196 236 Q 188 236 188 222 Q 188 208 196 208 Z" {...z('tr-tanques')} />
      <path d="M 376 24 L 388 24 L 388 204 L 376 204 Z" {...z('tr-tanques')} />
      {/* Luz posterior */}
      <path d="M 590 196 L 604 196 L 604 210 L 590 210 Z" {...z('tr-posterior', 'stop')} />
      {/* Ruedas */}
      {rueda(111)}{rueda(442)}{rueda(506)}
      </g>
      {etiqueta('tr-capo', fx(112), 172, 'CAPÓ')}
      {etiqueta('tr-cabina', fx(240), 76, 'CABINA')}
      {etiqueta('tr-puertas', fx(247), 176, 'PUERTA')}
      {etiqueta('tr-dormitorio', fx(336), 120, 'DORMIT.')}
      {etiqueta('tr-tanques', fx(248), 226, 'TANQUE')}
      {etiqueta('tr-chasis', fx(490), 186, 'CHASIS')}
    </svg>
  );
};

const TractoFrontal: React.FC<DibujoProps> = ({ z, etiqueta }) => (
  <svg viewBox="0 0 400 320" className="w-full max-w-[340px]">
    <Defs />
    <Suelo x1={70} x2={330} y={300} />
    {/* Deflector y cabina */}
    <path d="M 128 52 L 140 20 Q 142 16 148 16 L 252 16 Q 258 16 260 20 L 272 52 Z" {...z('tr-cabina')} />
    <path d="M 108 52 L 292 52 L 292 164 L 108 164 Z" {...z('tr-cabina')} />
    <path d="M 112 58 L 288 58 L 284 70 L 116 70 Z" fill="#cbd5e1" style={NP} />
    {/* Parabrisas */}
    <path d="M 120 74 L 198 74 L 198 128 L 116 128 Z" {...z('tr-vidrios', 'vidrio')} />
    <path d="M 202 74 L 280 74 L 284 128 L 202 128 Z" {...z('tr-vidrios', 'vidrio')} />
    {/* Espejos */}
    <path d="M 108 84 L 94 84 M 292 84 L 306 84" stroke="#64748b" strokeWidth="3" style={NP} />
    <path d="M 72 70 L 94 70 L 94 126 L 72 126 Z" {...z('tr-espejos')} />
    <path d="M 306 70 L 328 70 L 328 126 L 306 126 Z" {...z('tr-espejos')} />
    {/* Capó / parrilla */}
    <path d="M 138 164 L 262 164 L 272 238 L 128 238 Z" {...z('tr-capo')} />
    {[178, 190, 202, 214, 226].map(y => <path key={y} d={`M 142 ${y} L 258 ${y}`} stroke="#94a3b8" strokeWidth="2" style={NP} />)}
    {/* Guardafangos */}
    <path d="M 84 212 Q 92 186 128 184 L 128 238 L 84 238 Z" {...z('tr-guardafangos')} />
    <path d="M 316 212 Q 308 186 272 184 L 272 238 L 316 238 Z" {...z('tr-guardafangos')} />
    {/* Faros */}
    <path d="M 92 214 L 124 214 L 124 232 L 92 232 Z" {...z('tr-luces-del', 'luz')} />
    <path d="M 276 214 L 308 214 L 308 232 L 276 232 Z" {...z('tr-luces-del', 'luz')} />
    {/* Parachoque */}
    <path d="M 76 238 L 324 238 L 320 266 L 80 266 Z" {...z('tr-parachoque')} />
    {/* Ruedas (de frente) */}
    <path d="M 90 266 L 124 266 L 124 304 L 90 304 Z" {...z('tr-ruedas', 'oscuro')} />
    <path d="M 276 266 L 310 266 L 310 304 L 276 304 Z" {...z('tr-ruedas', 'oscuro')} />
    {etiqueta('tr-vidrios', 200, 104, 'PARABRISAS')}
    {etiqueta('tr-capo', 200, 202, 'CAPÓ / PARRILLA')}
    {etiqueta('tr-parachoque', 200, 256, 'PARACHOQUE')}
  </svg>
);

const TractoPosterior: React.FC<DibujoProps> = ({ z, etiqueta }) => (
  <svg viewBox="0 0 400 320" className="w-full max-w-[340px]">
    <Defs />
    <Suelo x1={50} x2={350} y={300} />
    {/* Deflector y parte trasera del dormitorio */}
    <path d="M 128 44 L 140 16 L 260 16 L 272 44 Z" {...z('tr-cabina')} />
    <path d="M 110 44 L 290 44 L 290 172 L 110 172 Z" {...z('tr-dormitorio')} />
    {/* Chimeneas */}
    <path d="M 90 20 L 102 20 L 102 196 L 90 196 Z" {...z('tr-tanques')} />
    <path d="M 298 20 L 310 20 L 310 196 L 298 196 Z" {...z('tr-tanques')} />
    {/* Conexiones de aire */}
    <path d="M 172 178 L 228 178 L 228 190 L 172 190 Z" {...z('tr-aire')} />
    {/* Quinta rueda y largueros */}
    <path d="M 140 196 L 260 196 L 264 210 L 136 210 Z" {...z('tr-chasis', 'oscuro')} />
    <path d="M 146 210 L 164 210 L 164 262 L 146 262 Z" {...z('tr-chasis', 'oscuro')} />
    <path d="M 236 210 L 254 210 L 254 262 L 236 262 Z" {...z('tr-chasis', 'oscuro')} />
    {/* Luces posteriores */}
    <path d="M 112 244 L 144 244 L 144 258 L 112 258 Z" {...z('tr-posterior', 'stop')} />
    <path d="M 256 244 L 288 244 L 288 258 L 256 258 Z" {...z('tr-posterior', 'stop')} />
    {/* Loderas */}
    <path d="M 100 262 L 140 262 L 140 300 L 100 300 Z" {...z('tr-guardafangos', 'oscuro')} />
    <path d="M 260 262 L 300 262 L 300 300 L 260 300 Z" {...z('tr-guardafangos', 'oscuro')} />
    {/* Ruedas duales */}
    <path d="M 52 238 L 96 238 L 96 302 L 52 302 Z" {...z('tr-ruedas', 'oscuro')} />
    <path d="M 304 238 L 348 238 L 348 302 L 304 302 Z" {...z('tr-ruedas', 'oscuro')} />
    <path d="M 74 238 L 74 302 M 326 238 L 326 302" stroke="#94a3b8" strokeWidth="2" style={NP} />
    {etiqueta('tr-dormitorio', 200, 112, 'DORMITORIO / CABINA')}
    {etiqueta('tr-aire', 200, 172, 'AIRE')}
    {etiqueta('tr-chasis', 200, 236, 'CHASIS / 5.ª RUEDA')}
  </svg>
);

// ──────────────────────────────── BUS ────────────────────────────────
const BusLado: React.FC<DibujoProps & { lado: 'izq' | 'der' }> = ({ z, etiqueta, lado }) => {
  const zonaLado = `bus-lateral-${lado}`;
  // El lado derecho se dibuja espejado (frente a la derecha) y con las puertas de pasajeros
  const espejo = lado === 'der';
  const ruedaZ: DibujoProps['z'] = (id, v) => z(id === '__rueda' ? 'bus-ruedas' : id, v);
  const fx = (x: number) => (espejo ? 640 - x : x);
  return (
    <svg viewBox="0 0 640 280" className="w-full max-w-[560px]">
      <Defs />
      <Suelo x1={20} x2={620} y={252} />
      <g transform={espejo ? 'translate(640 0) scale(-1 1)' : undefined}>
        {/* Techo y equipo de A/C */}
        <path d="M 52 42 Q 56 34 70 34 L 596 34 Q 608 34 610 44 L 610 54 L 50 54 Z" {...z('bus-techo')} />
        <path d="M 300 22 L 420 22 Q 426 22 426 28 L 426 34 L 296 34 L 296 28 Q 296 22 300 22 Z" {...z('bus-techo')} />
        {/* Costado (paneles, bodegas y ventanas) */}
        <path d="M 50 54 L 610 54 L 610 226 L 40 226 L 40 120 Z" {...z(zonaLado)} />
        {/* Ventanas */}
        {[100, 170, 240, 310, 380, 450, 520].map(x => (
          <path key={x} d={`M ${x} 66 L ${x + 62} 66 L ${x + 62} 128 L ${x} 128 Z`} fill="#bfe3f8" stroke="#7fc4ec" style={NP} />
        ))}
        {/* Tapas de bodega */}
        {[180, 260, 340, 420].map(x => (
          <path key={x} d={`M ${x} 164 L ${x + 72} 164 L ${x + 72} 214 L ${x} 214 Z`} fill="none" stroke="#94a3b8" strokeDasharray="4 3" style={NP} />
        ))}
        {/* Puertas de pasajeros (solo lado derecho) */}
        {espejo && (
          <>
            <path d="M 58 70 L 94 70 L 94 222 L 58 222 Z" fill="#dbeefa" stroke="#64748b" strokeWidth="1.5" style={NP} />
            <path d="M 76 70 L 76 222" stroke="#64748b" style={NP} />
            <path d="M 330 70 L 366 70 L 366 222 L 330 222 Z" fill="#dbeefa" stroke="#64748b" strokeWidth="1.5" style={NP} />
            <path d="M 348 70 L 348 222" stroke="#64748b" style={NP} />
          </>
        )}
        {/* Franja decorativa */}
        <path d="M 40 142 L 610 142 L 610 150 L 40 150 Z" fill="#38b4f6" opacity="0.55" style={NP} />
        {/* Frente (máscara) y parabrisas en canto */}
        <path d="M 22 120 L 50 56 L 58 56 L 52 226 L 24 226 Q 18 222 18 210 Z" {...z('bus-frente')} />
        <path d="M 28 116 L 50 60 L 56 60 L 50 116 Z" {...z('bus-vidrios-del', 'vidrio')} />
        {/* Espejo tipo antena */}
        <path d="M 44 70 Q 24 60 20 84" fill="none" stroke="#64748b" strokeWidth="3" style={NP} />
        <path d="M 12 84 L 26 84 L 26 108 L 12 108 Z" {...z('bus-vidrios-del')} />
        {/* Posterior */}
        <path d="M 610 54 L 624 60 L 626 222 L 610 226 Z" {...z('bus-posterior')} />
        {/* Ruedas */}
        <Rueda cx={128} cy={226} r={28} z={ruedaZ} />
        <Rueda cx={478} cy={226} r={28} z={ruedaZ} />
      </g>
      {etiqueta(zonaLado, fx(330), espejo ? 190 : 108, lado === 'der' ? 'LATERAL DERECHO' : 'LATERAL IZQUIERDO')}
      {etiqueta('bus-techo', fx(362), 16, 'TECHO / A/C')}
    </svg>
  );
};

const BusFrontal: React.FC<DibujoProps> = ({ z, etiqueta }) => (
  <svg viewBox="0 0 400 320" className="w-full max-w-[340px]">
    <Defs />
    <Suelo x1={80} x2={320} y={298} />
    <path d="M 118 14 L 282 14 Q 290 14 290 22 L 290 34 L 110 34 L 110 22 Q 110 14 118 14 Z" {...z('bus-techo')} />
    {/* Letrero, máscara y parachoque */}
    <path d="M 96 34 L 304 34 L 308 270 L 92 270 Z" {...z('bus-frente')} />
    <path d="M 106 40 L 294 40 L 294 58 L 106 58 Z" fill="#1e293b" style={NP} />
    <text x="200" y="53" textAnchor="middle" fontSize="11" fontWeight="800" fill="#fbbf24" style={NP}>RUTA</text>
    {/* Parabrisas */}
    <path d="M 104 62 L 198 62 L 198 182 L 100 182 Z" {...z('bus-vidrios-del', 'vidrio')} />
    <path d="M 202 62 L 296 62 L 300 182 L 202 182 Z" {...z('bus-vidrios-del', 'vidrio')} />
    {/* Espejos tipo antena */}
    <path d="M 98 70 Q 66 64 64 104 M 302 70 Q 334 64 336 104" fill="none" stroke="#64748b" strokeWidth="3" style={NP} />
    <path d="M 54 102 L 72 102 L 72 140 L 54 140 Z" {...z('bus-vidrios-del')} />
    <path d="M 328 102 L 346 102 L 346 140 L 328 140 Z" {...z('bus-vidrios-del')} />
    {/* Faros y rejilla (detalle de la máscara) */}
    <path d="M 104 214 L 140 214 L 140 232 L 104 232 Z" fill="#fef3c7" stroke="#f59e0b" style={NP} />
    <path d="M 260 214 L 296 214 L 296 232 L 260 232 Z" fill="#fef3c7" stroke="#f59e0b" style={NP} />
    {[200, 208, 216, 224].map(y => <path key={y} d={`M 160 ${y} L 240 ${y}`} stroke="#94a3b8" strokeWidth="2" style={NP} />)}
    <path d="M 92 246 L 308 246" stroke="#94a3b8" strokeWidth="2" style={NP} />
    {/* Ruedas */}
    <path d="M 108 270 L 140 270 L 140 304 L 108 304 Z" {...z('bus-ruedas', 'oscuro')} />
    <path d="M 260 270 L 292 270 L 292 304 L 260 304 Z" {...z('bus-ruedas', 'oscuro')} />
    {etiqueta('bus-vidrios-del', 200, 126, 'PARABRISAS')}
    {etiqueta('bus-frente', 200, 262, 'FRENTE / MÁSCARA')}
  </svg>
);

const BusPosterior: React.FC<DibujoProps> = ({ z, etiqueta }) => (
  <svg viewBox="0 0 400 320" className="w-full max-w-[340px]">
    <Defs />
    <Suelo x1={80} x2={320} y={298} />
    <path d="M 118 14 L 282 14 Q 290 14 290 22 L 290 34 L 110 34 L 110 22 Q 110 14 118 14 Z" {...z('bus-techo')} />
    <path d="M 96 34 L 304 34 L 308 270 L 92 270 Z" {...z('bus-posterior')} />
    {/* Luna posterior, letrero, tapa de motor, luces */}
    <path d="M 110 44 L 290 44 L 290 120 L 110 120 Z" fill="#bfe3f8" stroke="#7fc4ec" style={NP} />
    <path d="M 120 128 L 280 128 L 280 144 L 120 144 Z" fill="#1e293b" style={NP} />
    <path d="M 118 154 L 282 154 L 282 236 L 118 236 Z" fill="none" stroke="#94a3b8" strokeDasharray="4 3" style={NP} />
    {[170, 182, 194].map(y => <path key={y} d={`M 150 ${y} L 250 ${y}`} stroke="#94a3b8" strokeWidth="2" style={NP} />)}
    <path d="M 98 160 L 112 160 L 112 226 L 98 226 Z M 288 160 L 302 160 L 302 226 L 288 226 Z" fill="#fca5a5" stroke="#dc2626" style={NP} />
    <path d="M 92 246 L 308 246" stroke="#94a3b8" strokeWidth="2" style={NP} />
    <path d="M 108 270 L 140 270 L 140 304 L 108 304 Z" {...z('bus-ruedas', 'oscuro')} />
    <path d="M 260 270 L 292 270 L 292 304 L 260 304 Z" {...z('bus-ruedas', 'oscuro')} />
    {etiqueta('bus-posterior', 200, 214, 'POSTERIOR / TAPA DE MOTOR')}
  </svg>
);

// ───────────────────── CAMIÓN de cabina chata (tipo HD78) ─────────────────────
const CamionLateral: React.FC<DibujoProps & { lado?: 'izq' | 'der' }> = ({ z, etiqueta, lado = 'izq' }) => {
  const espejo = lado === 'der';
  const fx = (x: number) => (espejo ? 640 - x : x);
  const ruedaZ: DibujoProps['z'] = (id, v) => z(id === '__rueda' ? 'cm-ruedas' : id, v);
  return (
    <svg viewBox="0 0 640 290" className="w-full max-w-[560px]">
      <Defs />
      <Suelo x1={20} x2={620} y={262} />
      <g transform={espejo ? 'translate(640 0) scale(-1 1)' : undefined}>
      {/* Furgón / carrocería */}
      <path d="M 184 40 L 612 40 L 612 206 L 184 206 Z" {...z('cm-carroceria')} />
      {[254, 324, 394, 464, 534].map(x => <path key={x} d={`M ${x} 46 L ${x} 200`} stroke="#cbd5e1" strokeWidth="2" style={NP} />)}
      {/* Chasis */}
      <path d="M 40 206 L 614 206 L 614 218 L 40 218 Z" {...z('cm-chasis', 'oscuro')} />
      {/* Cabina chata */}
      <path d="M 38 206 L 32 124 Q 30 76 60 66 L 162 62 Q 174 62 174 74 L 174 206 Z" {...z('cm-cabina')} />
      {/* Frente / máscara (de canto) */}
      <path d="M 32 128 L 40 128 L 44 206 L 38 206 Z" {...z('cm-frente')} />
      {/* Parabrisas de canto */}
      <path d="M 34 120 L 40 80 L 54 76 L 48 120 Z" {...z('cm-vidrios', 'vidrio')} />
      {/* Puerta */}
      <path d="M 62 94 L 152 92 L 152 196 L 62 196 Z" {...z('cm-puertas')} />
      <path d="M 68 100 L 146 98 L 146 138 L 68 140 Z" fill="#bfe3f8" stroke="#7fc4ec" style={NP} />
      <rect x="132" y="150" width="12" height="4" rx="2" fill="#94a3b8" style={NP} />
      {/* Espejo */}
      <path d="M 34 96 L 22 92" stroke="#64748b" strokeWidth="3" style={NP} />
      <path d="M 10 80 L 24 80 L 24 112 L 10 112 Z" {...z('cm-espejos')} />
      {/* Faro y parachoque */}
      <path d="M 34 178 L 46 178 L 46 194 L 34 194 Z" {...z('cm-luces-del', 'luz')} />
      <path d="M 18 206 L 46 206 L 48 232 L 22 232 Q 16 230 16 222 Z" {...z('cm-parachoque')} />
      {/* Guardafango / estribo delantero y guardafango trasero */}
      <path d="M 56 216 Q 98 168 142 216 L 132 216 Q 98 184 66 216 Z" {...z('cm-guardafangos')} />
      <path d="M 152 196 L 174 196 L 174 208 L 152 208 Z" {...z('cm-guardafangos')} />
      <path d="M 424 206 Q 474 170 524 206 L 514 206 Q 474 182 434 206 Z" {...z('cm-guardafangos')} />
      {/* Tanque */}
      <path d="M 206 220 L 286 220 Q 294 220 294 232 Q 294 244 286 244 L 206 244 Q 198 244 198 232 Q 198 220 206 220 Z" {...z('cm-tanques')} />
      {/* Luz posterior */}
      <path d="M 604 192 L 618 192 L 618 206 L 604 206 Z" {...z('cm-posterior', 'stop')} />
      {/* Ruedas */}
      <Rueda cx={99} cy={238} r={26} z={ruedaZ} />
      <Rueda cx={474} cy={238} r={26} z={ruedaZ} />
      </g>
      {etiqueta('cm-carroceria', fx(398), 126, 'FURGÓN / CARROCERÍA')}
      {etiqueta('cm-cabina', fx(110), 82, 'CABINA')}
      {etiqueta('cm-puertas', fx(106), 176, 'PUERTA')}
      {etiqueta('cm-tanques', fx(246), 236, 'TANQUE')}
      {etiqueta('cm-chasis', fx(360), 232, 'CHASIS')}
    </svg>
  );
};

const CamionFrontal: React.FC<DibujoProps> = ({ z, etiqueta }) => (
  <svg viewBox="0 0 400 320" className="w-full max-w-[340px]">
    <Defs />
    <Suelo x1={70} x2={330} y={300} />
    {/* Cabina (techo y costados) */}
    <path d="M 96 44 Q 96 24 116 24 L 284 24 Q 304 24 304 44 L 304 210 L 96 210 Z" {...z('cm-cabina')} />
    {/* Parabrisas */}
    <path d="M 112 50 L 288 50 L 284 124 L 116 124 Z" {...z('cm-vidrios', 'vidrio')} />
    <path d="M 200 50 L 200 124" stroke="#7fc4ec" style={NP} />
    {/* Frente / máscara */}
    <path d="M 106 130 L 294 130 L 294 204 L 106 204 Z" {...z('cm-frente')} />
    {[146, 156, 166].map(y => <path key={y} d={`M 160 ${y} L 240 ${y}`} stroke="#94a3b8" strokeWidth="2" style={NP} />)}
    {/* Faros */}
    <path d="M 110 176 L 148 176 L 148 196 L 110 196 Z" {...z('cm-luces-del', 'luz')} />
    <path d="M 252 176 L 290 176 L 290 196 L 252 196 Z" {...z('cm-luces-del', 'luz')} />
    {/* Espejos */}
    <path d="M 96 74 L 80 74 M 304 74 L 320 74" stroke="#64748b" strokeWidth="3" style={NP} />
    <path d="M 60 60 L 80 60 L 80 116 L 60 116 Z" {...z('cm-espejos')} />
    <path d="M 320 60 L 340 60 L 340 116 L 320 116 Z" {...z('cm-espejos')} />
    {/* Estribos / guardafangos */}
    <path d="M 72 176 L 96 176 L 96 224 L 72 224 Z" {...z('cm-guardafangos')} />
    <path d="M 304 176 L 328 176 L 328 224 L 304 224 Z" {...z('cm-guardafangos')} />
    {/* Parachoque */}
    <path d="M 84 210 L 316 210 L 312 244 L 88 244 Z" {...z('cm-parachoque')} />
    {/* Ruedas */}
    <path d="M 88 248 L 124 248 L 124 300 L 88 300 Z" {...z('cm-ruedas', 'oscuro')} />
    <path d="M 276 248 L 312 248 L 312 300 L 276 300 Z" {...z('cm-ruedas', 'oscuro')} />
    {etiqueta('cm-cabina', 200, 40, 'TECHO / CABINA')}
    {etiqueta('cm-vidrios', 200, 94, 'PARABRISAS')}
    {etiqueta('cm-frente', 200, 190, 'FRENTE / MÁSCARA')}
    {etiqueta('cm-parachoque', 200, 232, 'PARACHOQUE')}
  </svg>
);

const CamionPosterior: React.FC<DibujoProps> = ({ z, etiqueta }) => (
  <svg viewBox="0 0 400 320" className="w-full max-w-[340px]">
    <Defs />
    <Suelo x1={50} x2={350} y={300} />
    {/* Puertas posteriores del furgón */}
    <path d="M 70 20 L 330 20 L 330 232 L 70 232 Z" {...z('cm-carroceria')} />
    <path d="M 200 26 L 200 226" stroke="#94a3b8" strokeWidth="2" style={NP} />
    {[60, 120, 180].map(y => <g key={y} style={NP}><rect x="74" y={y} width="8" height="16" fill="#94a3b8" /><rect x="318" y={y} width="8" height="16" fill="#94a3b8" /></g>)}
    <path d="M 188 120 L 194 120 L 194 160 L 188 160 Z M 206 120 L 212 120 L 212 160 L 206 160 Z" fill="#64748b" style={NP} />
    {/* Defensa / chasis */}
    <path d="M 96 240 L 304 240 L 304 256 L 96 256 Z" {...z('cm-chasis', 'oscuro')} />
    {/* Luces */}
    <path d="M 74 238 L 96 238 L 96 258 L 74 258 Z" {...z('cm-posterior', 'stop')} />
    <path d="M 304 238 L 326 238 L 326 258 L 304 258 Z" {...z('cm-posterior', 'stop')} />
    {/* Loderas */}
    <path d="M 110 262 L 146 262 L 146 298 L 110 298 Z" {...z('cm-guardafangos', 'oscuro')} />
    <path d="M 254 262 L 290 262 L 290 298 L 254 298 Z" {...z('cm-guardafangos', 'oscuro')} />
    {/* Ruedas duales */}
    <path d="M 56 252 L 104 252 L 104 302 L 56 302 Z" {...z('cm-ruedas', 'oscuro')} />
    <path d="M 296 252 L 344 252 L 344 302 L 296 302 Z" {...z('cm-ruedas', 'oscuro')} />
    <path d="M 80 252 L 80 302 M 320 252 L 320 302" stroke="#94a3b8" strokeWidth="2" style={NP} />
    {etiqueta('cm-carroceria', 200, 90, 'PUERTAS DE FURGÓN')}
    {etiqueta('cm-chasis', 200, 276, 'DEFENSA / CHASIS')}
  </svg>
);

// ───────────────────── VAN / MINIVAN ─────────────────────
const VanLateral: React.FC<DibujoProps & { lado: 'izq' | 'der' }> = ({ z, etiqueta, lado }) => {
  const espejo = lado === 'der';
  const fx = (x: number) => (espejo ? 640 - x : x);
  const ruedaZ: DibujoProps['z'] = (id, v) => z(id === '__rueda' ? 'vn-ruedas' : id, v);
  // Del lado derecho va la puerta corrediza; del izquierdo, el panel central fijo
  const centro = espejo ? 'vn-corrediza' : 'vn-costados';
  return (
    <svg viewBox="0 0 640 280" className="w-full max-w-[560px]">
      <Defs />
      <Suelo x1={20} x2={620} y={256} />
      <g transform={espejo ? 'translate(640 0) scale(-1 1)' : undefined}>
        {/* Techo */}
        <path d="M 166 56 Q 172 42 192 42 L 588 42 Q 606 42 608 56 L 608 64 L 160 64 Z" {...z('vn-techo')} />
        {/* Parabrisas de canto */}
        <path d="M 118 128 L 162 62 L 176 62 L 134 130 Z" {...z('vn-vidrios', 'vidrio')} />
        {/* Capó corto */}
        <path d="M 34 152 Q 38 134 70 130 L 118 126 L 124 138 L 42 160 Z" {...z('vn-frente')} />
        {/* Guardafango delantero */}
        <path d="M 40 162 L 126 140 L 136 212 L 124 212 A 36 36 0 0 0 56 212 L 40 212 Z" {...z('vn-guardafangos')} />
        {/* Puerta delantera */}
        <path d="M 136 132 L 178 64 L 252 64 L 252 212 L 138 212 Z" {...z('vn-puertas-del')} />
        <path d="M 150 128 L 184 74 L 244 74 L 244 128 Z" fill="#bfe3f8" stroke="#7fc4ec" style={NP} />
        <rect x="226" y="142" width="14" height="4" rx="2" fill="#94a3b8" style={NP} />
        {/* Centro: corrediza (der) o panel fijo (izq) */}
        <path d="M 252 64 L 404 64 L 404 212 L 252 212 Z" {...z(centro)} />
        <path d="M 262 74 L 394 74 L 394 128 L 262 128 Z" fill="#bfe3f8" stroke="#7fc4ec" style={NP} />
        {espejo && <path d="M 258 168 L 398 168" stroke="#94a3b8" strokeWidth="2" strokeDasharray="5 4" style={NP} />}
        {/* Costado trasero */}
        <path d="M 404 64 L 606 64 L 608 200 L 558 200 A 38 38 0 0 0 482 200 L 404 212 Z" {...z('vn-costados')} />
        <path d="M 414 74 L 590 74 L 590 128 L 414 128 Z" fill="#bfe3f8" stroke="#7fc4ec" style={NP} />
        {/* Zócalo */}
        <path d="M 136 212 L 482 206 L 482 218 L 136 222 Z" {...z('vn-estructura', 'oscuro')} />
        {/* Ópticas y parachoques */}
        <path d="M 40 164 L 64 158 L 66 176 L 42 180 Z" {...z('vn-luces-del', 'luz')} />
        <path d="M 604 96 L 618 98 L 618 138 L 606 138 Z" {...z('vn-luces-tra', 'stop')} />
        <path d="M 20 188 L 50 186 L 52 224 L 26 224 Q 18 222 18 210 Z" {...z('vn-parachoque-del')} />
        <path d="M 604 186 L 622 188 Q 628 206 620 222 L 604 224 Z" {...z('vn-parachoque-tra')} />
        {/* Espejo */}
        <path d="M 118 108 L 132 104 L 136 122 L 122 126 Z" {...z('vn-espejos')} />
        {/* Ruedas */}
        <Rueda cx={90} cy={226} r={26} z={ruedaZ} />
        <Rueda cx={520} cy={226} r={26} z={ruedaZ} />
      </g>
      {etiqueta('vn-techo', fx(388), 36, 'TECHO')}
      {etiqueta('vn-puertas-del', fx(196), 176, 'PUERTA')}
      {etiqueta(centro, fx(328), 152, espejo ? 'CORREDIZA' : 'PANEL')}
      {etiqueta('vn-costados', fx(500), 152, 'COSTADO')}
      {etiqueta('vn-frente', fx(80), 124, 'CAPÓ')}
      {etiqueta('vn-guardafangos', fx(82), 188, 'GUARDAF.')}
    </svg>
  );
};

const VanFrontal: React.FC<DibujoProps> = ({ z, etiqueta }) => (
  <svg viewBox="0 0 400 320" className="w-full max-w-[340px]">
    <Defs />
    <Suelo x1={70} x2={330} y={298} />
    <path d="M 100 24 L 300 24 Q 310 24 310 34 L 310 40 L 90 40 L 90 34 Q 90 24 100 24 Z" {...z('vn-techo')} />
    <path d="M 92 42 L 308 42 L 304 132 L 96 132 Z" {...z('vn-vidrios', 'vidrio')} />
    <path d="M 66 72 L 84 72 L 84 112 L 66 112 Z" {...z('vn-espejos')} />
    <path d="M 316 72 L 334 72 L 334 112 L 316 112 Z" {...z('vn-espejos')} />
    <path d="M 90 50 L 84 76 M 310 50 L 316 76" stroke="#64748b" strokeWidth="3" style={NP} />
    <path d="M 94 136 L 306 136 L 312 202 L 88 202 Z" {...z('vn-frente')} />
    {[160, 170, 180].map(y => <path key={y} d={`M 150 ${y} L 250 ${y}`} stroke="#94a3b8" strokeWidth="2" style={NP} />)}
    <path d="M 94 158 L 140 158 L 140 182 L 94 182 Z" {...z('vn-luces-del', 'luz')} />
    <path d="M 260 158 L 306 158 L 306 182 L 260 182 Z" {...z('vn-luces-del', 'luz')} />
    <path d="M 74 146 L 90 138 L 90 202 L 74 202 Z" {...z('vn-guardafangos')} />
    <path d="M 310 138 L 326 146 L 326 202 L 310 202 Z" {...z('vn-guardafangos')} />
    <path d="M 78 202 L 322 202 L 318 240 L 82 240 Z" {...z('vn-parachoque-del')} />
    <path d="M 92 244 L 126 244 L 126 296 L 92 296 Z" {...z('vn-ruedas', 'oscuro')} />
    <path d="M 274 244 L 308 244 L 308 296 L 274 296 Z" {...z('vn-ruedas', 'oscuro')} />
    {etiqueta('vn-vidrios', 200, 92, 'PARABRISAS')}
    {etiqueta('vn-frente', 200, 196, 'CAPÓ / FRENTE')}
    {etiqueta('vn-parachoque-del', 200, 228, 'PARACHOQUE')}
  </svg>
);

const VanPosterior: React.FC<DibujoProps> = ({ z, etiqueta }) => (
  <svg viewBox="0 0 400 320" className="w-full max-w-[340px]">
    <Defs />
    <Suelo x1={70} x2={330} y={298} />
    <path d="M 100 20 L 300 20 Q 310 20 310 30 L 310 36 L 90 36 L 90 30 Q 90 20 100 20 Z" {...z('vn-techo')} />
    <path d="M 90 38 L 310 38 L 316 236 L 84 236 Z" {...z('vn-porton')} />
    <path d="M 108 50 L 292 50 L 292 134 L 108 134 Z" fill="#bfe3f8" stroke="#7fc4ec" style={NP} />
    <rect x="188" y="150" width="24" height="6" rx="3" fill="#94a3b8" style={NP} />
    <path d="M 160 176 L 240 176 L 240 196 L 160 196 Z" fill="none" stroke="#94a3b8" strokeDasharray="4 3" style={NP} />
    <path d="M 82 110 L 98 110 L 98 196 L 84 196 Z" {...z('vn-luces-tra', 'stop')} />
    <path d="M 302 110 L 318 110 L 316 196 L 302 196 Z" {...z('vn-luces-tra', 'stop')} />
    <path d="M 78 236 L 322 236 L 318 268 L 82 268 Z" {...z('vn-parachoque-tra')} />
    <path d="M 92 270 L 126 270 L 126 300 L 92 300 Z" {...z('vn-ruedas', 'oscuro')} />
    <path d="M 274 270 L 308 270 L 308 300 L 274 300 Z" {...z('vn-ruedas', 'oscuro')} />
    {etiqueta('vn-porton', 200, 216, 'PORTÓN TRASERO')}
    {etiqueta('vn-parachoque-tra', 200, 256, 'PARACHOQUE')}
  </svg>
);

const VISTAS: Record<Tipo, Vista[]> = {
  VAN: [
    { id: 'izq', label: 'Lateral izq.', Svg: (p) => <VanLateral {...p} lado="izq" />,
      zonas: ['vn-techo', 'vn-vidrios', 'vn-frente', 'vn-guardafangos', 'vn-puertas-del', 'vn-costados', 'vn-estructura', 'vn-luces-del', 'vn-luces-tra', 'vn-parachoque-del', 'vn-parachoque-tra', 'vn-espejos', 'vn-ruedas'] },
    { id: 'der', label: 'Lateral der.', Svg: (p) => <VanLateral {...p} lado="der" />,
      zonas: ['vn-techo', 'vn-vidrios', 'vn-frente', 'vn-guardafangos', 'vn-puertas-del', 'vn-corrediza', 'vn-costados', 'vn-estructura', 'vn-luces-del', 'vn-luces-tra', 'vn-parachoque-del', 'vn-parachoque-tra', 'vn-espejos', 'vn-ruedas'] },
    { id: 'frontal', label: 'Frontal', Svg: VanFrontal,
      zonas: ['vn-techo', 'vn-vidrios', 'vn-espejos', 'vn-frente', 'vn-luces-del', 'vn-guardafangos', 'vn-parachoque-del', 'vn-ruedas'] },
    { id: 'posterior', label: 'Posterior', Svg: VanPosterior,
      zonas: ['vn-techo', 'vn-porton', 'vn-luces-tra', 'vn-parachoque-tra', 'vn-ruedas'] },
  ],
  CAMION: [
    { id: 'izq', label: 'Lateral izq.', Svg: (p) => <CamionLateral {...p} lado="izq" />,
      zonas: ['cm-carroceria', 'cm-chasis', 'cm-cabina', 'cm-frente', 'cm-vidrios', 'cm-puertas', 'cm-espejos', 'cm-luces-del', 'cm-parachoque', 'cm-guardafangos', 'cm-tanques', 'cm-posterior', 'cm-ruedas'] },
    { id: 'der', label: 'Lateral der.', Svg: (p) => <CamionLateral {...p} lado="der" />,
      zonas: ['cm-carroceria', 'cm-chasis', 'cm-cabina', 'cm-frente', 'cm-vidrios', 'cm-puertas', 'cm-espejos', 'cm-luces-del', 'cm-parachoque', 'cm-guardafangos', 'cm-tanques', 'cm-posterior', 'cm-ruedas'] },
    { id: 'frontal', label: 'Frontal', Svg: CamionFrontal,
      zonas: ['cm-cabina', 'cm-vidrios', 'cm-frente', 'cm-luces-del', 'cm-espejos', 'cm-guardafangos', 'cm-parachoque', 'cm-ruedas'] },
    { id: 'posterior', label: 'Posterior', Svg: CamionPosterior,
      zonas: ['cm-carroceria', 'cm-chasis', 'cm-posterior', 'cm-guardafangos', 'cm-ruedas'] },
  ],
  TRACTO: [
    { id: 'izq', label: 'Lateral izq.', Svg: (p) => <TractoLateral {...p} lado="izq" />,
      zonas: ['tr-capo', 'tr-parachoque', 'tr-luces-del', 'tr-cabina', 'tr-puertas', 'tr-espejos', 'tr-vidrios', 'tr-dormitorio', 'tr-guardafangos', 'tr-tanques', 'tr-chasis', 'tr-ruedas', 'tr-posterior'] },
    { id: 'der', label: 'Lateral der.', Svg: (p) => <TractoLateral {...p} lado="der" />,
      zonas: ['tr-capo', 'tr-parachoque', 'tr-luces-del', 'tr-cabina', 'tr-puertas', 'tr-espejos', 'tr-vidrios', 'tr-dormitorio', 'tr-guardafangos', 'tr-tanques', 'tr-chasis', 'tr-ruedas', 'tr-posterior'] },
    { id: 'frontal', label: 'Frontal', Svg: TractoFrontal,
      zonas: ['tr-cabina', 'tr-vidrios', 'tr-espejos', 'tr-capo', 'tr-guardafangos', 'tr-luces-del', 'tr-parachoque', 'tr-ruedas'] },
    { id: 'posterior', label: 'Posterior', Svg: TractoPosterior,
      zonas: ['tr-cabina', 'tr-dormitorio', 'tr-tanques', 'tr-aire', 'tr-chasis', 'tr-posterior', 'tr-guardafangos', 'tr-ruedas'] },
  ],
  BUS: [
    { id: 'izq', label: 'Lateral izq.', Svg: (p) => <BusLado {...p} lado="izq" />,
      zonas: ['bus-techo', 'bus-lateral-izq', 'bus-frente', 'bus-vidrios-del', 'bus-posterior', 'bus-ruedas'] },
    { id: 'der', label: 'Lateral der.', Svg: (p) => <BusLado {...p} lado="der" />,
      zonas: ['bus-techo', 'bus-lateral-der', 'bus-frente', 'bus-vidrios-del', 'bus-posterior', 'bus-ruedas'] },
    { id: 'frontal', label: 'Frontal', Svg: BusFrontal,
      zonas: ['bus-techo', 'bus-frente', 'bus-vidrios-del', 'bus-ruedas'] },
    { id: 'posterior', label: 'Posterior', Svg: BusPosterior,
      zonas: ['bus-techo', 'bus-posterior', 'bus-ruedas'] },
  ],
};

export default function HeavyVehicleDiagram({ tipo, selectedZones, onZoneClick, activeZone, selectedSubcomponents = [], colores }: Props) {
  const vistas = VISTAS[tipo];
  const [vistaId, setVistaId] = useState(vistas[0].id);
  const vista = vistas.find(v => v.id === vistaId) ?? vistas[0];

  const cuenta = (zonaId: string) => selectedSubcomponents.filter(s => s.zonaId === zonaId).length;

  const z: DibujoProps['z'] = (zoneId, variante = 'claro') => {
    const activa = activeZone === zoneId;
    const marcada = selectedZones.includes(zoneId);
    const base =
      variante === 'oscuro' ? 'fill-slate-500/80 stroke-slate-700'
      : variante === 'vidrio' ? 'fill-sky-200/80 stroke-sky-400'
      : variante === 'luz' ? 'fill-amber-100 stroke-amber-500'
      : variante === 'stop' ? 'fill-red-300 stroke-red-600'
      : 'fill-white/90 stroke-surface-600';
    return {
      className: clsx(
        'cursor-pointer transition-all duration-200 [stroke-width:1.5]',
        activa ? 'fill-brand-500/50 stroke-brand-600'
          : colores?.[zoneId] ? COLOR_DANIO[colores[zoneId]]
          : marcada ? 'fill-brand-400/30 stroke-brand-500'
          : clsx(base, 'hover:fill-brand-500/20 hover:stroke-brand-500')
      ),
      style: { filter: activa ? 'url(#hv-glow-active)' : undefined },
      onClick: () => onZoneClick(zoneId),
      role: 'button',
      'aria-label': ZONE_BY_ID[zoneId]?.label,
      'aria-pressed': marcada,
    } as React.SVGProps<SVGPathElement>;
  };

  const etiqueta = (zoneId: string, x: number, y: number, texto: string) => {
    const n = cuenta(zoneId);
    return (
      <g key={`${zoneId}-${x}-${y}`} style={NP}>
        <text x={x} y={y} textAnchor="middle" fontSize="10" fontWeight="800" letterSpacing="0.06em"
          fill={activeZone === zoneId ? '#03669f' : '#64748b'}>
          {texto}
        </text>
        {n > 0 && (
          <g>
            <circle cx={x + texto.length * 3.6 + 10} cy={y - 4} r="8" fill="#0e9be6" />
            <text x={x + texto.length * 3.6 + 10} y={y - 0.5} textAnchor="middle" fontSize="9" fontWeight="800" fill="#fff">{n}</text>
          </g>
        )}
      </g>
    );
  };

  const cuentaVista = (v: Vista) => selectedSubcomponents.filter(s => v.zonas.includes(s.zonaId)).length;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5 bg-surface-900 border border-surface-800 rounded-xl p-1.5 shadow-inner">
        {vistas.map(v => {
          const n = cuentaVista(v);
          const actual = v.id === vista.id;
          return (
            <button
              key={v.id}
              type="button"
              onClick={() => setVistaId(v.id)}
              className={clsx(
                'flex-1 flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-lg text-[11px] sm:text-xs font-semibold uppercase tracking-wider min-h-[40px]',
                actual ? 'bg-brand-500 text-white shadow-lg shadow-brand-500/15' : 'text-slate-500 hover:bg-surface-800'
              )}
            >
              {v.label}
              {n > 0 && (
                <span className={clsx('inline-flex items-center justify-center w-5 h-5 text-[10px] font-bold rounded-full', actual ? 'bg-white text-brand-600' : 'bg-brand-500 text-white')}>
                  {n}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="bg-gradient-to-b from-surface-900 to-surface-950 border border-surface-800 rounded-2xl p-4 flex items-center justify-center min-h-[300px] shadow-2xl relative overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(#bae3fd_1px,transparent_1px)] [background-size:16px_16px] opacity-25 pointer-events-none" />
        <div className="relative w-full flex justify-center">
          <vista.Svg z={z} etiqueta={etiqueta} />
        </div>
      </div>

      <p className="text-[11px] text-slate-500 text-center">
        Toca una parte {tipo === 'VAN' ? 'de la van' : tipo === 'BUS' ? 'del bus' : tipo === 'CAMION' ? 'del camión' : 'del tracto'} para ver sus piezas. Eléctrico, aire, interior y mecánica están en la lista de abajo.
      </p>
    </div>
  );
}
