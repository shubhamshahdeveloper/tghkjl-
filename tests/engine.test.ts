import assert from 'node:assert/strict';
import {
  convertBlueprintToHabitatLayout,
  detectRoomsFromRgbaBuffer,
} from '../src/engine/blueprintDetector';
import {
  checkGhostPlacementValidity,
  computePlayerTelemetry,
  isPositionInsideHabitat,
  resolveFirstPersonMove,
} from '../src/engine/firstPersonPhysics';
import { DEFAULT_SAMPLE_MISSION, generateThreeLayouts } from '../src/engine/generator';
import {
  checkZoneWithinModuleCylinder,
  computeExitPathsBFS,
  zonesOverlap,
} from '../src/engine/geometry';
import { optimizeHabitatLayout } from '../src/engine/optimizer';
import {
  buildStarterTemplateLayout,
  compute2DConflicts,
  snapZonePosition2D,
  STARTER_TEMPLATES,
  validateZoneCandidate2D,
} from '../src/engine/plan2dHelpers';
import {
  computeAdaptedTargetPerCrew,
  computeRequiredZoneVolume,
  validateHabitatLayout,
} from '../src/engine/rulesEngine';
import { useHabiForgeStore } from '../src/store/useHabiForgeStore';
import {
  compareCrewDayLayouts,
  evaluateBreakTest,
  prepareEmergencyDrill,
  runBodyClearanceCheck,
  runCrewDaySimulation,
  runHatchFailureTest,
  runMissionStressTest,
} from '../src/engine/simulations';
import {
  computeFittedCameraPose,
  computeSolarWingWorldRectXZ,
  computeStationBounds3D,
  getClearedSolarWingSides,
  getModuleFootprintXZ,
  rectsOverlapXZ,
} from '../src/engine/stationBounds';

function runTests() {
  console.log('Running HabiForge Engine Tests...');

  // 1. Generator creates 3 deterministic, valid layouts
  const variants = generateThreeLayouts(DEFAULT_SAMPLE_MISSION);
  assert.equal(variants.length, 3, 'Should generate 3 layout variants');

  for (const layout of variants) {
    const res = validateHabitatLayout(layout);
    assert.equal(res.criticalCount, 0, `${layout.strategy} should have 0 critical issues`);
    assert.ok(res.totalScore >= 70, `${layout.strategy} should score >= 70 (got ${res.totalScore})`);
    assert.ok(
      res.exitPaths.every((ep) => ep.reachable),
      `${layout.strategy} should have 100% BFS exit reachability`
    );
  }
  console.log('✓ Generator & baseline validation passed for all 3 strategies');

  // 2. Cylinder geometry bounds & overlap checks
  const testLayout = JSON.parse(JSON.stringify(variants[1])); // crew_comfort
  const habMod = testLayout.modules.find((m: any) => m.id === 'mod-hab')!;
  const sleepZone = testLayout.zones.find((z: any) => z.type === 'sleep')!;
  const insideCheck = checkZoneWithinModuleCylinder(sleepZone, habMod);
  assert.equal(insideCheck.inside, true, 'Generated sleep zone must fit inside cylinder');

  // Move sleep outside cylinder wall -> must fail cylinder check & cap score at <= 50
  const oobLayout = JSON.parse(JSON.stringify(testLayout));
  oobLayout.zones.find((z: any) => z.type === 'sleep')!.position[2] = 4.5;
  const oobVal = validateHabitatLayout(oobLayout);
  assert.equal(oobVal.cappedByCriticalSafety, true, 'Out-of-bounds must cap score at 50');
  assert.ok(oobVal.totalScore <= 50, 'Total score must be <= 50 on safety failure');
  console.log('✓ Cylinder containment & 50-point critical safety cap passed');

  // 3. Overlap detection
  const overlapLayout = JSON.parse(JSON.stringify(testLayout));
  const z0 = overlapLayout.zones[0];
  const z1 = overlapLayout.zones[1];
  assert.equal(zonesOverlap(z0, z1).overlapping, false, 'Baseline zones must not overlap');
  z1.moduleId = z0.moduleId;
  z1.position = [...z0.position];
  assert.equal(zonesOverlap(z0, z1).overlapping, true, 'Co-located zones must overlap');
  console.log('✓ 3D overlap detection passed');

  // 4. BFS exit blockage check
  const blockedLayout = JSON.parse(JSON.stringify(testLayout));
  for (const h of blockedLayout.hatches) {
    if (h.isExit) h.blocked = true;
  }
  const blockedBfs = computeExitPathsBFS(
    blockedLayout.modules,
    blockedLayout.zones,
    blockedLayout.hatches
  );
  assert.ok(
    blockedBfs.every((p) => !p.reachable),
    'Blocking all exits must mark zones unreachable in BFS'
  );
  console.log('✓ BFS exit pathfinding & blockage detection passed');

  // 5. Demo conflict scenario: move Exercise beside Sleep -> validate -> optimize
  const conflictLayout = JSON.parse(JSON.stringify(variants[1]));
  const sleep = conflictLayout.zones.find((z: any) => z.type === 'sleep')!;
  const exercise = conflictLayout.zones.find((z: any) => z.type === 'exercise')!;
  // Place Exercise in the same forward habitation module next to Sleep
  exercise.moduleId = sleep.moduleId;
  exercise.position = [sleep.position[0] + 2.1, sleep.position[1], sleep.position[2]];
  exercise.rotation = [...sleep.rotation];

  const conflictVal = validateHabitatLayout(conflictLayout);
  assert.ok(
    conflictVal.issues.some(
      (i) => i.severity === 'critical' && i.ruleName.includes('Sleep–Exercise')
    ),
    'Placing Exercise next to Sleep must trigger Sleep–Exercise Acoustic violation'
  );

  const opts = optimizeHabitatLayout(conflictLayout);
  assert.ok(opts.length >= 1, 'Optimizer must propose at least 1 valid improvement');
  assert.ok(opts[0].scoreGain > 0, 'Top optimizer candidate must yield positive score gain');
  assert.equal(
    opts[0].validation.criticalCount,
    0,
    'Top optimizer candidate should resolve critical conflict'
  );
  // 6. Stage 0 Correctness Tests:
  //    a) Single-cylinder and multi-module configs (various lengths, radii, crew sizes, module counts)
  //       must generate ZERO overlaps and keep EVERY zone inside its parent module.
  const missionMatrix = [
    {
      ...DEFAULT_SAMPLE_MISSION,
      id: 'm-single',
      habitatShape: 'single_cylinder' as const,
      moduleCount: 1,
      moduleLength: 10.0,
      moduleRadius: 2.3,
      crewSize: 4,
    },
    {
      ...DEFAULT_SAMPLE_MISSION,
      id: 'm-compact',
      habitatShape: 'modular_station' as const,
      moduleCount: 2,
      moduleLength: 5.5,
      moduleRadius: 1.95,
      crewSize: 2,
    },
    {
      ...DEFAULT_SAMPLE_MISSION,
      id: 'm-large',
      habitatShape: 'modular_station' as const,
      moduleCount: 6,
      moduleLength: 9.0,
      moduleRadius: 2.5,
      crewSize: 8,
    },
  ];

  for (const cfg of missionMatrix) {
    const generated = generateThreeLayouts(cfg);
    for (const layout of generated) {
      const modMap = new Map(layout.modules.map((m) => [m.id, m]));
      for (let i = 0; i < layout.zones.length; i++) {
        const za = layout.zones[i];
        const mod = modMap.get(za.moduleId);
        assert.ok(mod, `${cfg.id}/${layout.strategy}: zone ${za.id} must have valid parent module`);
        const bounds = checkZoneWithinModuleCylinder(za, mod!);
        assert.equal(
          bounds.inside,
          true,
          `${cfg.id}/${layout.strategy}: zone ${za.id} must be inside ${mod!.id}`
        );
        for (let j = i + 1; j < layout.zones.length; j++) {
          const zb = layout.zones[j];
          assert.equal(
            zonesOverlap(za, zb).overlapping,
            false,
            `${cfg.id}/${layout.strategy}: ${za.id} and ${zb.id} must not overlap`
          );
        }
      }
      const val = validateHabitatLayout(layout);
      const spatialIssues = val.issues.filter(
        (i) => i.ruleName === 'Zone Spatial Overlap' || i.ruleName.includes('Pressure Shell Breach')
      );
      assert.equal(
        spatialIssues.length,
        0,
        `${cfg.id}/${layout.strategy} must have 0 spatial/hull issues`
      );
    }
  }
  console.log('✓ Stage 0: All generated topologies/sizes have zero overlaps and 100% containment');

  //    b) Repeated validation replaces results & checks each zone pair strictly once
  const pairTestLayout = JSON.parse(JSON.stringify(variants[1]));
  pairTestLayout.zones[1].moduleId = pairTestLayout.zones[0].moduleId;
  pairTestLayout.zones[1].position = [...pairTestLayout.zones[0].position];
  const run1 = validateHabitatLayout(pairTestLayout);
  const run2 = validateHabitatLayout(pairTestLayout);
  assert.equal(run1.issues.length, run2.issues.length, 'Validation must replace results on each run');
  const overlapIssues = run2.issues.filter((i) => i.ruleName === 'Zone Spatial Overlap');
  assert.equal(overlapIssues.length, 1, 'Each overlapping zone pair must be reported strictly once');
  console.log('✓ Stage 0: Single-pair check & fresh result replacement passed');

  // 7. Stage 1 First-Person Physics, Collision, Hatch Traversal & Ghost Placement Tests
  const fpLayout = JSON.parse(JSON.stringify(variants[1])) as (typeof variants)[number];
  const nodeMod = fpLayout.modules.find((m) => m.shape === 'node') || fpLayout.modules[0];
  const spawn: [number, number, number] = [
    nodeMod.position[0],
    nodeMod.position[1],
    nodeMod.position[2],
  ];
  assert.equal(isPositionInsideHabitat(spawn, fpLayout), true, 'Node center must be inside habitat');

  // Trying to clip straight up through the pressure ceiling must stop inside hull
  const roofAttempt: [number, number, number] = [spawn[0], spawn[1] + 5.0, spawn[2]];
  const resolvedRoof = resolveFirstPersonMove(spawn, roofAttempt, fpLayout);
  assert.equal(
    isPositionInsideHabitat(resolvedRoof, fpLayout),
    true,
    'Resolved roof collision must remain inside pressure hull'
  );
  assert.ok(resolvedRoof[1] < spawn[1] + nodeMod.radius, 'Roof collision must stop ceiling clip');

  // Lateral wall clip inside cylindrical habitation module must stop within cylinder radius
  const cylMod = fpLayout.modules.find((m) => m.shape === 'cylinder')!;
  const cylSpawn: [number, number, number] = [
    cylMod.position[0],
    cylMod.position[1],
    cylMod.position[2],
  ];
  const wallAttempt: [number, number, number] = [cylSpawn[0], cylSpawn[1], cylSpawn[2] + 6.0];
  const resolvedWall = resolveFirstPersonMove(cylSpawn, wallAttempt, fpLayout);
  assert.equal(
    isPositionInsideHabitat(resolvedWall, fpLayout),
    true,
    'Resolved lateral collision must remain inside pressure hull'
  );
  assert.ok(resolvedWall[2] < cylSpawn[2] + cylMod.radius, 'Side wall collision must clamp Z inside hull');

  // Passing through an unblocked inter-module hatch must succeed
  const interHatch = fpLayout.hatches.find((h) => !h.blocked && h.moduleBId);
  if (interHatch) {
    assert.equal(
      isPositionInsideHabitat(interHatch.position, fpLayout),
      true,
      'Open inter-module hatch aperture must allow first-person pass-through'
    );
    // Blocking the hatch must block pass-through
    interHatch.blocked = true;
    assert.equal(
      isPositionInsideHabitat(interHatch.position, fpLayout),
      false,
      'Blocked inter-module hatch must prevent pass-through'
    );
    interHatch.blocked = false;
  }

  // Equipment OBB push-out collision: attempting to move into a zone rack center pushes player out
  const targetZone = fpLayout.zones[0];
  const beforeDist = Math.hypot(
    spawn[0] - targetZone.position[0],
    spawn[2] - targetZone.position[2]
  );
  const resolvedRack = resolveFirstPersonMove(
    spawn,
    [targetZone.position[0], targetZone.position[1], targetZone.position[2]],
    fpLayout
  );
  const insideRackAfter =
    Math.abs(resolvedRack[0] - targetZone.position[0]) < targetZone.dimensions[0] * 0.25 &&
    Math.abs(resolvedRack[2] - targetZone.position[2]) < targetZone.dimensions[2] * 0.25;
  assert.equal(insideRackAfter, false, `Player must not clip into ${targetZone.id} (from d=${beforeDist.toFixed(2)})`);

  // Telemetry & ghost placement validity checks
  const telemetry = computePlayerTelemetry(spawn, fpLayout);
  assert.ok(telemetry.moduleId, 'Telemetry must identify current module');
  assert.ok(telemetry.nearestExitDistanceM !== null, 'Telemetry must compute nearest active exit');

  const validGhost = checkGhostPlacementValidity(
    targetZone,
    targetZone.position,
    targetZone.rotation[1] || 0,
    fpLayout
  );
  assert.equal(validGhost.valid, true, 'Zone at its own valid bay must validate cleanly');

  const invalidGhost = checkGhostPlacementValidity(
    targetZone,
    [targetZone.position[0], targetZone.position[1], targetZone.position[2] + 5.0],
    0,
    fpLayout
  );
  assert.equal(invalidGhost.valid, false, 'Out-of-hull ghost preview must be flagged invalid');
  console.log('✓ Stage 1: First-person wall/equipment collision, hatch traversal & ghost placement passed');

  // 8. Stage 3 Unique Preliminary Engineering Checks
  const hatchFailure = runHatchFailureTest(variants[1]);
  assert.equal(
    hatchFailure.totalHatchesTested,
    variants[1].hatches.length,
    'Hatch failure test must evaluate every hatch individually'
  );
  assert.ok(
    hatchFailure.spofCount >= 1,
    'Modular station with single-corridor branches must detect SPOF hatches'
  );

  const crewSim = runCrewDaySimulation(variants[1]);
  assert.ok(crewSim.totalTravelDistanceM > 0, 'Crew day sim must compute real 3D travel distance');
  assert.equal(crewSim.hourlyActivities.length, 24, 'Crew day sim must cover 24 hours');
  const crewCmp = compareCrewDayLayouts(variants[0], variants[1]);
  assert.equal(
    typeof crewCmp.travelDeltaM,
    'number',
    'Crew day comparison must compute travel delta between two layouts'
  );

  const drillSetup = prepareEmergencyDrill(variants[1], variants[1].modules[0].id);
  assert.ok(drillSetup.blockedHatchIds.length >= 1, 'Emergency drill must isolate hazard module hatches');
  assert.ok(drillSetup.routePoints.length >= 2, 'Emergency drill must compute valid egress route');

  const stressMild = runMissionStressTest(variants[1], 4, 90);
  const stressExtreme = runMissionStressTest(variants[1], 14, 720);
  assert.ok(
    stressExtreme.stressedScore <= stressMild.stressedScore,
    'Higher crew/duration stress must tighten NHV and comfort rules'
  );
  assert.ok(
    stressExtreme.volumePerCrew < stressMild.volumePerCrew,
    'Volume per crew must drop proportionally under higher crew stress'
  );

  const clearanceSlim = runBodyClearanceCheck(variants[1], {
    label: 'IVA Crew',
    widthM: 0.54,
    depthM: 0.44,
    heightM: 1.72,
  });
  const clearanceWide = runBodyClearanceCheck(variants[1], {
    label: 'Wide Cargo',
    widthM: 1.25,
    depthM: 1.15,
    heightM: 2.2,
  });
  assert.ok(
    clearanceWide.pinchCount >= clearanceSlim.pinchCount && clearanceWide.pinchCount > 0,
    'Wider astronaut/cargo envelope must flag narrow hatch/corridor pinch points'
  );
  console.log('✓ Stage 3: Hatch failure SPOF, crew day sim, drill, stress test & body clearance passed');

  // 9. 2D Plan Helpers (Starter Templates, Snap Guides, Live 2D Validation & Conflicts)
  for (const tpl of STARTER_TEMPLATES) {
    const tplLayout = buildStarterTemplateLayout(tpl.id);
    const tplVal = validateHabitatLayout(tplLayout);
    assert.ok(tplLayout.zones.length >= 6, `Template ${tpl.id} must populate habitat zones`);
    assert.equal(tplVal.criticalCount, 0, `Template ${tpl.id} must have 0 critical issues`);
  }
  const tplBase = buildStarterTemplateLayout('balanced_outpost');
  const zTest = tplBase.zones[0];
  const valid2D = validateZoneCandidate2D(
    zTest,
    zTest.position,
    zTest.dimensions,
    zTest.rotation[1] || 0,
    tplBase
  );
  assert.equal(valid2D.valid, true, 'Zone at baseline position must pass 2D validation');

  const invalid2D = validateZoneCandidate2D(
    zTest,
    [zTest.position[0], 0, zTest.position[2] + 8.0],
    zTest.dimensions,
    0,
    tplBase
  );
  assert.equal(invalid2D.valid, false, 'Out-of-hull 2D candidate must fail validation');
  assert.ok(invalid2D.reason.length > 0, 'Invalid 2D candidate must report a human-readable reason');

  const snapCheck = snapZonePosition2D(
    zTest.position[0] + 0.04,
    zTest.position[2],
    zTest.dimensions,
    zTest.rotation[1] || 0,
    tplBase,
    { snapEnabled: true, excludeIds: [zTest.id] }
  );
  assert.ok(Number.isFinite(snapCheck.x) && Number.isFinite(snapCheck.z), '2D snap must return finite coordinates');

  const conflictPairLayout = JSON.parse(JSON.stringify(tplBase));
  conflictPairLayout.zones[1].moduleId = conflictPairLayout.zones[0].moduleId;
  conflictPairLayout.zones[1].position = [...conflictPairLayout.zones[0].position];
  const conflictPairVal = validateHabitatLayout(conflictPairLayout);
  const c2d = compute2DConflicts(conflictPairLayout, conflictPairVal);
  assert.ok(c2d.length >= 1, 'Overlapping zones must yield 2D conflict connector lines');
  console.log('✓ 2D Plan helpers: starter templates, snap guides, 2D validation & conflicts passed');

  // 10. Solar truss outward clearance & whole-station camera fit checks
  for (const cfg of missionMatrix) {
    const generated = generateThreeLayouts(cfg);
    for (const layout of generated) {
      for (const mod of layout.modules) {
        const startZ = mod.radius + 0.72;
        const clearedSides = getClearedSolarWingSides(mod, layout.modules, startZ, 5.4, 1.05);
        for (const side of clearedSides) {
          const wingRect = computeSolarWingWorldRectXZ(mod, side, startZ, 5.4, 1.05);
          for (const other of layout.modules) {
            const modRect = getModuleFootprintXZ(other, 0.05);
            assert.equal(
              rectsOverlapXZ(wingRect, modRect),
              false,
              `${cfg.id}/${layout.strategy}: solar wing on ${mod.id} (side ${side}) must not cross ${other.id}`
            );
          }
        }
      }
      const bounds = computeStationBounds3D(layout);
      const pose = computeFittedCameraPose(layout, 50, 1.6);
      const camDist = Math.hypot(
        pose.position[0] - pose.target[0],
        pose.position[1] - pose.target[1],
        pose.position[2] - pose.target[2]
      );
      assert.ok(
        camDist > bounds.radius,
        `${cfg.id}/${layout.strategy}: fitted camera distance (${camDist.toFixed(1)}) must exceed bounding radius (${bounds.radius.toFixed(1)})`
      );
    }
  }
  console.log('✓ Solar truss outward clearance & full-station camera bounds passed');

  // 11. Break Test Flagship Mode (Weak Hatch vs No Weak Hatch), Rule Sources & Non-Mutating Stress Test
  //    a) Layout with a weak hatch (SPOF)
  const weakLayout = JSON.parse(JSON.stringify(variants[1])) as (typeof variants)[number];
  const weakBeforeJson = JSON.stringify(weakLayout);
  const weakEval = evaluateBreakTest(weakLayout);
  assert.ok(weakEval.hatchTest.spofCount >= 1, 'Weak layout must identify at least 1 SPOF hatch');
  assert.ok(
    weakEval.blocked.reachableZones < weakEval.normal.reachableZones,
    'Blocking the weak hatch must drop reachable zones in the Hatch blocked column'
  );
  assert.ok(
    weakEval.blocked.cutoffZoneIds.length >= 1 && weakEval.blocked.cutoffZoneNames.length >= 1,
    'Break test must list cut-off zone IDs and names when a weak hatch fails'
  );
  assert.ok(
    weakEval.whatChangedBlocked.length >= 1,
    'Break test must summarize what changed when the weak hatch is blocked'
  );
  assert.ok(
    weakEval.suggestedFixes.length >= 1,
    'Break test must propose at least 1 geometry-checked fix for a weak hatch'
  );

  for (const fix of weakEval.suggestedFixes) {
    assert.ok(
      fix.afterFixWhileBlockedStats.reachableZones > weakEval.blocked.reachableZones ||
        fix.hatchSweepAfterFix.spofCount < weakEval.normal.spofCount,
      `Fix "${fix.title}" must demonstrably rescue egress or reduce SPOF count`
    );
    const modMap = new Map(fix.proposedLayout.modules.map((m) => [m.id, m]));
    for (let i = 0; i < fix.proposedLayout.zones.length; i++) {
      const za = fix.proposedLayout.zones[i];
      const mod = modMap.get(za.moduleId)!;
      assert.equal(
        checkZoneWithinModuleCylinder(za, mod).inside,
        true,
        `Fix "${fix.title}" must keep zone ${za.id} inside hull`
      );
      for (let j = i + 1; j < fix.proposedLayout.zones.length; j++) {
        assert.equal(
          zonesOverlap(za, fix.proposedLayout.zones[j]).overlapping,
          false,
          `Fix "${fix.title}" must create zero zone overlaps`
        );
      }
    }
  }
  assert.equal(
    JSON.stringify(weakLayout),
    weakBeforeJson,
    'evaluateBreakTest must never mutate the input layout before explicit Accept Fix confirmation'
  );

  //    b) Layout without a weak hatch (zero SPOFs across every single hatch)
  const dualExitSingleVariants = generateThreeLayouts({
    ...DEFAULT_SAMPLE_MISSION,
    id: 'm-dual-exit-no-spof',
    habitatShape: 'single_cylinder',
    moduleCount: 1,
    moduleLength: 10.5,
    moduleRadius: 2.35,
    crewSize: 4,
  });
  const strongLayout = JSON.parse(
    JSON.stringify(dualExitSingleVariants[2])
  ) as (typeof dualExitSingleVariants)[number];
  // Ensure at least two active external EVA exits exist on the cylinder so no single hatch is a SPOF
  const existingExits = strongLayout.hatches.filter((h) => h.isExit);
  if (existingExits.length < 2) {
    const hab = strongLayout.modules.find((m) => m.shape === 'cylinder') || strongLayout.modules[0];
    strongLayout.hatches.push({
      id: 'hatch-redundant-eva',
      label: 'Aft Redundant EVA Exit',
      moduleAId: hab.id,
      moduleBId: null,
      position: [hab.position[0] + hab.length / 2, hab.position[1], hab.position[2]],
      isExit: true,
      blocked: false,
    });
  }
  const strongEval = evaluateBreakTest(strongLayout);
  assert.equal(
    strongEval.hatchTest.spofCount,
    0,
    'Redundant dual-exit layout without a weak hatch must report 0 SPOFs'
  );
  assert.equal(
    strongEval.blocked.reachableZones,
    strongEval.normal.totalZones,
    'Layout without a weak hatch must retain 100% reachable zones'
  );

  //    c) Verify "No valid fix exists" branch when all bulkheads are boxed out / occupied
  const noFixLayout = JSON.parse(JSON.stringify(strongLayout)) as (typeof strongLayout);
  const firstMod = noFixLayout.modules[0];
  noFixLayout.hatches = [
    {
      id: 'hatch-only-1',
      label: 'Primary Exit',
      moduleAId: firstMod.id,
      moduleBId: null,
      position: [firstMod.position[0] - firstMod.length / 2, 0, 0],
      isExit: true,
      blocked: false,
    },
    // Surround all remaining bulkheads within 0.85m so isCandidateHatchGeomValid rejects new additions
    {
      id: 'hatch-decoy-aft',
      label: 'Blocked Aft Collar',
      moduleAId: firstMod.id,
      moduleBId: null,
      position: [firstMod.position[0] + firstMod.length / 2, 0, 0],
      isExit: false,
      blocked: true,
    },
    {
      id: 'hatch-decoy-plus-z',
      label: 'Blocked +Z Collar',
      moduleAId: firstMod.id,
      moduleBId: null,
      position: [firstMod.position[0], 0, firstMod.radius],
      isExit: false,
      blocked: true,
    },
    {
      id: 'hatch-decoy-minus-z',
      label: 'Blocked -Z Collar',
      moduleAId: firstMod.id,
      moduleBId: null,
      position: [firstMod.position[0], 0, -firstMod.radius],
      isExit: false,
      blocked: true,
    },
  ];
  const noFixEval = evaluateBreakTest(noFixLayout, 'hatch-only-1');
  assert.equal(noFixEval.suggestedFixes.length, 0, 'Boxed-out hull should return 0 fixes');
  assert.ok(
    noFixEval.noFixReason && noFixEval.noFixReason.toLowerCase().includes('no valid fix'),
    'Boxed-out hull with cutoff zones must surface explicit no-valid-fix explanation'
  );

  //    d) Rule Explainer source integrity (real citation or explicit "team default")
  const allowedSourcePrefixes = [
    'NTRS 20140016951',
    'NASA-STD-3001',
    'SAE 871415',
    'SAUCE 2024',
    'team default',
  ];
  for (const iss of conflictVal.issues) {
    assert.ok(
      allowedSourcePrefixes.some((p) => iss.source.includes(p)),
      `Rule "${iss.ruleName}" source "${iss.source}" must map strictly to verified docs or "team default"`
    );
  }

  //    e) Mission Stress Test non-mutation + live limit-change tracking
  const stressSnapBefore = JSON.stringify(variants[1]);
  const stressReport = runMissionStressTest(variants[1], 10, 400);
  assert.ok(
    stressReport.limitChanges.some((l) => l.changed),
    'Increasing crew & days must report changed Mission Stress limits'
  );
  assert.equal(
    stressReport.scoreDelta,
    stressReport.stressedScore - stressReport.baselineScore,
    'Stress scoreDelta must equal stressedScore - baselineScore'
  );
  assert.equal(
    JSON.stringify(variants[1]),
    stressSnapBefore,
    'Mission Stress Test must not mutate the baseline/saved layout'
  );
  console.log('✓ Break Test (weak vs non-weak hatch, no-fix edge case), Rule Explainer sources & Stress Test passed');

  //    f) Store interactivity: select zone/module/hatch, edit placement/properties, adjust mission rules & verify live targets
  const store = useHabiForgeStore.getState();
  store.loadSampleDemo();
  const s0 = useHabiForgeStore.getState();
  const editZone = s0.layout.zones.find((z) => z.type === 'sleep')!;
  const editMod = s0.layout.modules.find((m) => m.id === editZone.moduleId)!;
  const editHatch = s0.layout.hatches[0];

  // Select & edit Zone placement/name/rotation
  s0.selectItem(editZone.id, 'zone');
  assert.equal(useHabiForgeStore.getState().selectedKind, 'zone');
  s0.updateZone(editZone.id, {
    name: 'Crew Berth A1',
    position: [editZone.position[0] + 0.1, editZone.position[1], editZone.position[2]],
    rotation: [0, Math.PI / 2, 0],
  });
  const afterZoneEdit = useHabiForgeStore.getState().layout.zones.find((z) => z.id === editZone.id)!;
  assert.equal(afterZoneEdit.name, 'Crew Berth A1');
  assert.ok(
    Math.abs(afterZoneEdit.rotation[1] - Math.PI / 2) < 0.01,
    'Editing zone rotation must update Y rotation cleanly'
  );

  // Select & edit Module placement/dimensions -> live hull volume & validation updates
  useHabiForgeStore.getState().selectItem(editMod.id, 'module');
  assert.equal(useHabiForgeStore.getState().selectedKind, 'module');
  const prevNhv = useHabiForgeStore.getState().validation.volumeStats.netHabitableVolume;
  useHabiForgeStore.getState().updateModule(editMod.id, {
    name: 'Updated Hab Cylinder',
    radius: editMod.radius + 0.3,
    length: editMod.length + 0.5,
  });
  const afterModEdit = useHabiForgeStore.getState();
  assert.equal(afterModEdit.layout.modules.find((m) => m.id === editMod.id)!.name, 'Updated Hab Cylinder');
  assert.ok(
    afterModEdit.validation.volumeStats.netHabitableVolume > prevNhv,
    'Editing module dimensions must live-update Net Habitable Volume'
  );

  // Select & edit Hatch placement/properties -> live exit updates
  afterModEdit.selectItem(editHatch.id, 'hatch');
  assert.equal(useHabiForgeStore.getState().selectedKind, 'hatch');
  useHabiForgeStore.getState().updateHatch(editHatch.id, {
    label: 'Port Main Hatch Edited',
    position: [editHatch.position[0], 0.15, editHatch.position[2]],
  });
  const editedHatch = useHabiForgeStore.getState().layout.hatches.find((h) => h.id === editHatch.id)!;
  assert.equal(editedHatch.label, 'Port Main Hatch Edited');
  assert.equal(editedHatch.position[1], 0.15);

  // Adjust mission rules -> live NHV/crew & required zone volume target updates
  const targetBefore = useHabiForgeStore.getState().validation.volumeStats.targetVolumePerCrew;
  const sleepReqBefore = computeRequiredZoneVolume('sleep', useHabiForgeStore.getState().layout.mission);
  useHabiForgeStore.getState().updateMissionLive({ crewSize: 8, missionDays: 420 });
  const liveAfter = useHabiForgeStore.getState();
  const targetAfter = computeAdaptedTargetPerCrew(liveAfter.layout.mission);
  const sleepReqAfter = computeRequiredZoneVolume('sleep', liveAfter.layout.mission);
  assert.equal(liveAfter.validation.volumeStats.targetVolumePerCrew, targetAfter);
  assert.notEqual(targetAfter, targetBefore, 'Mission rule update must live-update adapted NHV/crew target');
  assert.ok(sleepReqAfter > sleepReqBefore, 'Increasing crew/days must increase required Sleep volume target live');
  console.log('✓ Zone/Module/Hatch editing & live Mission Rule target updates passed');

  // 12. Blueprint Import/Detection, Conversion, Custom Zones & Bidirectional Module CRUD
  const bw = 200;
  const bh = 120;
  const rgba = new Uint8ClampedArray(bw * bh * 4);
  // Fill light paper background
  for (let i = 0; i < bw * bh; i++) {
    rgba[i * 4] = 245;
    rgba[i * 4 + 1] = 245;
    rgba[i * 4 + 2] = 245;
    rgba[i * 4 + 3] = 255;
  }
  const drawRectWall = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const onBorder = x <= x0 + 2 || x >= x1 - 2 || y <= y0 + 2 || y >= y1 - 2;
        if (onBorder) {
          const p = (y * bw + x) * 4;
          rgba[p] = 20;
          rgba[p + 1] = 22;
          rgba[p + 2] = 26;
        }
      }
    }
  };
  // Draw two adjacent enclosed blueprint compartments (x: 20..96 and 98..176)
  drawRectWall(20, 22, 96, 98);
  drawRectWall(98, 22, 176, 98);

  const detectedBp = detectRoomsFromRgbaBuffer(rgba, bw, bh, 18);
  assert.equal(detectedBp.rooms.length, 2, 'Blueprint detector must extract 2 enclosed rooms');
  assert.ok(detectedBp.connections.length >= 1, 'Blueprint detector must infer connection between adjacent rooms');
  assert.ok(detectedBp.rooms[0].lengthM > 2 && detectedBp.rooms[0].widthM > 2, 'Detected rooms must have calibrated meter sizes');

  detectedBp.rooms[0].name = 'Botanical Hydroponics Bay';
  detectedBp.rooms[0].customColor = '#5FA8B2';
  const convertedLayout = convertBlueprintToHabitatLayout(
    detectedBp.rooms,
    detectedBp.connections,
    DEFAULT_SAMPLE_MISSION,
    'Blueprint Outpost Test'
  );
  assert.equal(convertedLayout.modules.length, 2, 'Converted blueprint must create 2 editable 3D modules');
  assert.equal(convertedLayout.zones.length, 2, 'Converted blueprint must create 2 editable interior zones');
  assert.equal(convertedLayout.zones[0].customLabel, 'Botanical Hydroponics Bay');
  assert.equal(convertedLayout.zones[0].customColor, '#5FA8B2');
  assert.ok(convertedLayout.hatches.filter((h) => h.isExit).length >= 2, 'Converted blueprint must include dual EVA exits');
  const convertedVal = validateHabitatLayout(convertedLayout);
  assert.equal(
    convertedVal.exitPaths.every((p) => p.reachable),
    true,
    'Every zone in converted blueprint must have reachable egress'
  );

  // Store custom zone + bidirectional module CRUD
  const st = useHabiForgeStore.getState();
  st.applyImportedBlueprintLayout(convertedLayout);
  const modBefore = useHabiForgeStore.getState().layout.modules.length;
  st.addCustomZone({
    name: 'Observatory Cupola',
    type: 'work',
    color: '#D48CA6',
    dimensions: [1.6, 1.4, 1.2],
  });
  const afterCustom = useHabiForgeStore.getState();
  const createdCustom = afterCustom.layout.zones.find((z) => z.customLabel === 'Observatory Cupola');
  assert.ok(createdCustom, 'addCustomZone must create zone with user-defined name');
  assert.equal(createdCustom!.customColor, '#D48CA6');
  assert.equal(createdCustom!.isCustom, true);

  afterCustom.addModuleAt({ name: 'Science Annex', shape: 'cylinder', position: [0, 0, 7], length: 6, radius: 2.2 });
  const afterModAdd = useHabiForgeStore.getState();
  assert.equal(afterModAdd.layout.modules.length, modBefore + 1, 'addModuleAt must add a module in shared layout');
  const addedMod = afterModAdd.layout.modules[afterModAdd.layout.modules.length - 1];
  const baseMod = afterModAdd.layout.modules[0];

  afterModAdd.moveModule(addedMod.id, [1.5, 0, 8.5]);
  const movedMod = useHabiForgeStore.getState().layout.modules.find((m) => m.id === addedMod.id)!;
  assert.equal(movedMod.position[0], 1.5);
  assert.equal(movedMod.position[2], 8.5);

  const hatchesBeforeConn = useHabiForgeStore.getState().layout.hatches.length;
  useHabiForgeStore.getState().connectModules(baseMod.id, addedMod.id);
  const afterConn = useHabiForgeStore.getState();
  assert.equal(afterConn.layout.hatches.length, hatchesBeforeConn + 1, 'connectModules must create an inter-module hatch');

  afterConn.deleteModule(addedMod.id);
  assert.equal(
    useHabiForgeStore.getState().layout.modules.length,
    modBefore,
    'deleteModule must remove module and keep shared state consistent'
  );
  console.log('✓ Blueprint detection, conversion, custom zones & bidirectional module CRUD passed');

  console.log('All tests passed!');
}

runTests();
