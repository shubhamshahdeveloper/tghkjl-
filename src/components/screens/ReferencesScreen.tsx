import React from 'react';

const REFERENCES = [
  {
    id: 1,
    code: 'NTRS 20140016951',
    citation:
      'NASA, Minimum Acceptable Net Habitable Volume for Long-Duration Exploration Missions',
    usage:
      'Provides the 25 m³ per crew member Net Habitable Volume (NHV) baseline derived from a 6-crew Mars Design Reference Mission, adapted dynamically to mission length and crew count.',
  },
  {
    id: 2,
    code: 'NTRS 20120009534',
    citation: 'NASA Habitat Functional-Volume Analysis',
    usage:
      'Supports up to 24% functional volume savings when compatible functions (e.g., galley dining and laptop/planning workstations) share physical envelope.',
  },
  {
    id: 3,
    code: 'NASA-STD-3001 Vol. 2',
    citation: 'NASA OCHMO-TB-035 Rev C, Acoustics',
    usage:
      'Establishes preliminary Noise Criterion (NC) zone reference labels (NC-50 work areas vs ~NC-30 sleep quarters) used in HabiForge acoustic adjacency checks.',
  },
  {
    id: 4,
    code: 'NTRS 20190025346',
    citation: 'NASA Noise and Crew Sleep Quality',
    usage:
      'Informs the Sleep–Exercise and Sleep–Work acoustic separation rules protecting crew sleep quality in closed microgravity hulls.',
  },
  {
    id: 5,
    code: 'AIAA SPACE 2013',
    citation:
      'Simon and Wilhite, Automated Habitat Interior Layout Tool (doi:10.2514/6.2013-5305)',
    usage:
      'Guides parametric cylindrical packaging, deterministic multi-objective layout generation, and automated swap/relocation scoring.',
  },
  {
    id: 6,
    code: 'SAE 871415',
    citation: 'Tullis, FACILE (1987)',
    usage:
      'Inspires the pairwise zone-adjacency conflict matrix (e.g., separating Waste/Hygiene from Galley/Food and isolating vibration sources from Medical).',
  },
  {
    id: 7,
    code: 'SAUCE 2024',
    citation: 'SAUCE: SpAcevehicle-bUilding Connectivity Evaluation',
    usage:
      'Informs graph-based BFS egress reachability across internal corridors, inter-module hatches, and external EVA/docking exit points.',
  },
];

const ASSET_CREDITS = [
  {
    id: 'nasa-ods',
    source: 'NASA 3D Resources',
    license: 'Public Domain',
    asset: 'Orbiter Docking System (orbiter_docking_system.glb)',
    usage:
      'Mounted on the primary cylindrical habitat bulkhead port for realistic berthing hardware proportions.',
  },
  {
    id: 'nasa-earth',
    source: 'NASA Visible Earth',
    license: 'Public Domain',
    asset: 'Blue Marble Earth 2K Surface, Normal, Specular & Cloud Maps',
    usage:
      'Renders high-resolution orbital day terrain, ocean glint, cloud deck, and Rayleigh horizon scatter.',
  },
  {
    id: 'poly-haven',
    source: 'Poly Haven',
    license: 'CC0 1.0 Universal',
    asset: 'metal_plate, cotton_jersey PBR Textures & studio_small_09_1k.hdr',
    usage:
      'Provides brushed alloy hull metalness/roughness, off-white Beta-cloth insulation fabric, and HDR metal reflections.',
  },
  {
    id: 'habiforge-audio',
    source: 'Web Audio Synthesis',
    license: 'CC0 1.0 Universal',
    asset: 'Orbital Approach, Hatch Dogging Latch & Cabin Equalization Soundscapes',
    usage:
      'Synthesized locally via Web Audio API with zero network asset requests or telemetry.',
  },
];

export const ReferencesScreen: React.FC = () => {
  return (
    <div className="max-w-[1040px] mx-auto px-6 py-8 space-y-6">
      <div className="pb-6 border-b border-[var(--line)] space-y-1">
        <div className="text-[12px] text-[var(--muted)]">Engineering Basis &amp; Literature</div>
        <h1 className="text-[28px] font-semibold leading-[1.15] tracking-[-0.015em] text-[var(--text)]">
          References &amp; Configurable Limits
        </h1>
        <p className="text-[13px] text-[var(--muted)] max-w-2xl leading-[1.5]">
          All rule thresholds are exposed in plain JSON as configurable engineering defaults for
          early-phase what-if exploration, never as flight certification.
        </p>
      </div>

      <div className="bg-[var(--panel)] border border-[var(--line)] rounded-[3px] divide-y divide-[var(--line)]">
        {REFERENCES.map((ref) => (
          <div
            key={ref.id}
            className="p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-baseline"
          >
            <div className="md:col-span-3 flex items-baseline gap-3">
              <span className="text-[12px] font-mono tabular-nums text-[var(--muted)]">
                {String(ref.id).padStart(2, '0')}
              </span>
              <span className="text-[12px] font-mono text-[var(--accent)]">{ref.code}</span>
            </div>
            <div className="md:col-span-9 space-y-1">
              <div className="text-[13px] font-semibold text-[var(--text)]">{ref.citation}</div>
              <p className="text-[12px] text-[var(--muted)] leading-[1.5]">{ref.usage}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="pt-2 space-y-3">
        <div className="text-[12px] text-[var(--muted)]">3D Models, Textures &amp; Environment Credits</div>
        <div className="bg-[var(--panel)] border border-[var(--line)] rounded-[3px] divide-y divide-[var(--line)]">
          {ASSET_CREDITS.map((credit) => (
            <div
              key={credit.id}
              className="p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-baseline"
            >
              <div className="md:col-span-3 space-y-0.5">
                <div className="text-[12px] font-mono text-[var(--accent)]">{credit.source}</div>
                <div className="text-[11px] font-mono text-[var(--muted)]">{credit.license}</div>
              </div>
              <div className="md:col-span-9 space-y-1">
                <div className="text-[13px] font-semibold text-[var(--text)]">{credit.asset}</div>
                <p className="text-[12px] text-[var(--muted)] leading-[1.5]">{credit.usage}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
