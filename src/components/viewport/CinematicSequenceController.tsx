import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import gsap from 'gsap';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { cinematicAudio } from '../../engine/cinematicAudio';
import { computeFittedCameraPose } from '../../engine/stationBounds';
import { useHabiForgeStore, resolveCinematicTarget } from '../../store/useHabiForgeStore';
import type { HabitatLayout, Vec3 } from '../../types/habitat';
import type { CinematicHatchRefs } from './CinematicDockingHatch';
import type { InteriorKitAssets } from './interiorKit';

export interface InteriorSectionLightsRefs {
  section0Ref: React.RefObject<THREE.PointLight | null>;
  section1Ref: React.RefObject<THREE.PointLight | null>;
  section2Ref: React.RefObject<THREE.PointLight | null>;
}

// Module-scope scratch math objects (zero allocations during animation ticks)
const _pos = new THREE.Vector3();
const _look = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _lookAhead = new THREE.Vector3();
const _matLook = new THREE.Matrix4();
const _quatTarget = new THREE.Quaternion();
const _amberColor = new THREE.Color(0xc99a4b);
const _greenColor = new THREE.Color(0x8a9a6b);
const _upVec = new THREE.Vector3(0, 1, 0);

/**
 * Subtle Depth of Field applied ONLY when viewing outside the habitat (skipped on software WebGL).
 */
export const OutsideDepthOfField: React.FC<{
  enabled: boolean;
  dofStrengthRef: React.MutableRefObject<number>;
  focusDistRef: React.MutableRefObject<number>;
}> = ({ enabled, dofStrengthRef, focusDistRef }) => {
  const { gl, scene, camera, size } = useThree();

  const composerRig = useMemo(() => {
    const composer = new EffectComposer(gl);
    const renderPass = new RenderPass(scene, camera);
    const bokehPass = new BokehPass(scene, camera, {
      focus: 14,
      aperture: 0.00011,
      maxblur: 0.0042,
    });
    const outputPass = new OutputPass();
    composer.addPass(renderPass);
    composer.addPass(bokehPass);
    composer.addPass(outputPass);
    return { composer, renderPass, bokehPass, outputPass };
  }, [gl, scene, camera]);

  useEffect(() => {
    composerRig.composer.setSize(size.width, size.height);
    composerRig.composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    if (camera instanceof THREE.PerspectiveCamera) {
      const uniforms = composerRig.bokehPass.uniforms as Record<string, THREE.IUniform>;
      uniforms['aspect'].value = camera.aspect;
      uniforms['nearClip'].value = camera.near;
      uniforms['farClip'].value = camera.far;
    }
  }, [composerRig, size.width, size.height, camera]);

  useEffect(() => {
    return () => {
      composerRig.bokehPass.dispose();
      composerRig.outputPass.dispose();
      composerRig.composer.dispose();
    };
  }, [composerRig]);

  useFrame(() => {
    if (!enabled) return;
    const strength = Math.max(0, Math.min(1, dofStrengthRef.current));
    if (strength <= 0.02) {
      gl.render(scene, camera);
      return;
    }
    composerRig.renderPass.camera = camera;
    composerRig.bokehPass.camera = camera;
    composerRig.bokehPass.enabled = true;
    const uniforms = composerRig.bokehPass.uniforms as Record<string, THREE.IUniform>;
    uniforms['focus'].value = Math.max(1.5, focusDistRef.current);
    uniforms['maxblur'].value = 0.0042 * strength;
    uniforms['aperture'].value = 0.00011 * strength;
    composerRig.composer.render();
  }, 1);

  return null;
};

interface CinematicSequenceControllerProps {
  layout: HabitatLayout;
  perspCamRef: React.RefObject<THREE.PerspectiveCamera | null>;
  orbitRef: React.RefObject<OrbitControlsImpl | null>;
  hatchRefs: CinematicHatchRefs;
  sectionLightsRefs: InteriorSectionLightsRefs;
  kitAssets: InteriorKitAssets;
  dofStrengthRef: React.MutableRefObject<number>;
  focusDistRef: React.MutableRefObject<number>;
  onTimelineComplete: (phase: 'entering' | 'exiting', settlePos: Vec3, settleYaw: number) => void;
}

export const CinematicSequenceController: React.FC<CinematicSequenceControllerProps> = ({
  layout,
  perspCamRef,
  orbitRef,
  hatchRefs,
  sectionLightsRefs,
  kitAssets,
  dofStrengthRef,
  focusDistRef,
  onTimelineComplete,
}) => {
  const cinematicPhase = useHabiForgeStore((s) => s.cinematicPhase);
  const cinematicHatchId = useHabiForgeStore((s) => s.cinematicHatchId);
  const cinematicSkipNonce = useHabiForgeStore((s) => s.cinematicSkipNonce);
  const reduceMotion = useHabiForgeStore((s) => s.reduceMotion);
  const audioMuted = useHabiForgeStore((s) => s.audioMuted);
  const firstPersonMode = useHabiForgeStore((s) => s.firstPersonMode);

  const tlRef = useRef<gsap.core.Timeline | null>(null);
  const lastProgressSyncRef = useRef(0);

  // Sync mute state immediately to Web Audio master gain
  useEffect(() => {
    cinematicAudio.setMuted(audioMuted);
  }, [audioMuted]);

  // Keep resting hatch & interior section lights consistent when idle
  useEffect(() => {
    if (cinematicPhase !== 'idle') return;
    if (hatchRefs.lockRingRef.current) hatchRefs.lockRingRef.current.rotation.z = 0;
    if (hatchRefs.doorHingeRef.current) hatchRefs.doorHingeRef.current.rotation.y = 0;
    if (hatchRefs.spillLightRef.current) hatchRefs.spillLightRef.current.intensity = 0;
    if (hatchRefs.spillConeMatRef.current) hatchRefs.spillConeMatRef.current.opacity = 0;
    if (hatchRefs.statusMatRef.current) {
      hatchRefs.statusMatRef.current.color.copy(_greenColor);
      hatchRefs.statusMatRef.current.emissive.copy(_greenColor);
      hatchRefs.statusMatRef.current.emissiveIntensity = 0.35;
    }

    const interiorOn = firstPersonMode ? 1 : 0;
    if (sectionLightsRefs.section0Ref.current) sectionLightsRefs.section0Ref.current.intensity = 1.65 * interiorOn;
    if (sectionLightsRefs.section1Ref.current) sectionLightsRefs.section1Ref.current.intensity = 1.65 * interiorOn;
    if (sectionLightsRefs.section2Ref.current) sectionLightsRefs.section2Ref.current.intensity = 1.65 * interiorOn;
    kitAssets.stripLightMat.emissiveIntensity = firstPersonMode ? 1.05 : 0.32;
    dofStrengthRef.current = firstPersonMode ? 0 : 1;
  }, [cinematicPhase, firstPersonMode, hatchRefs, sectionLightsRefs, kitAssets, dofStrengthRef]);

  // Handle Skip button cleanly
  useEffect(() => {
    if (cinematicSkipNonce === 0) return;
    const tl = tlRef.current;
    if (tl) {
      cinematicAudio.stopAll();
      tl.progress(1);
    }
  }, [cinematicSkipNonce]);

  // Build & run unified 8s GSAP timeline when cinematicPhase becomes 'entering' or 'exiting'
  useEffect(() => {
    if (cinematicPhase === 'idle') return;
    const persp = perspCamRef.current;
    if (!persp) return;

    const target = resolveCinematicTarget(layout, cinematicHatchId);
    const hatchPos = target.hatch
      ? new THREE.Vector3(...target.hatch.position)
      : new THREE.Vector3(0, 0, -4.2);
    const outDir = new THREE.Vector3(...target.outwardDir).normalize();
    const inDir = outDir.clone().negate();
    const sideDir = new THREE.Vector3().crossVectors(_upVec, outDir).normalize();
    const insideStartPos = new THREE.Vector3(...target.spawnPos);
    const insideLookEnd = insideStartPos.clone().addScaledVector(inDir, 3.5);

    const store = useHabiForgeStore.getState();
    const wideFit = computeFittedCameraPose(
      layout,
      persp.fov || store.cameraFov || 70,
      persp.aspect || 1.6
    );
    const wideCameraPos = new THREE.Vector3(...wideFit.position);
    const wideTargetPos = new THREE.Vector3(...wideFit.target);
    cinematicAudio.unlockFromGesture();
    cinematicAudio.setMuted(store.audioMuted);

    const applyVisualState = (opts: {
      lockRing: number;
      doorOpen: number;
      spillLight: number;
      sec0: number;
      sec1: number;
      sec2: number;
      dofWeight: number;
      focusDist: number;
    }) => {
      if (hatchRefs.lockRingRef.current) {
        hatchRefs.lockRingRef.current.rotation.z = opts.lockRing * (Math.PI / 4);
      }
      if (hatchRefs.doorHingeRef.current) {
        // Swing outward away from tunnel (-Y hinge axis opens outer plate cleanly to -108 deg)
        hatchRefs.doorHingeRef.current.rotation.y = -opts.doorOpen * 1.88;
      }
      if (hatchRefs.statusMatRef.current) {
        hatchRefs.statusMatRef.current.color.lerpColors(_amberColor, _greenColor, opts.lockRing);
        hatchRefs.statusMatRef.current.emissive.lerpColors(_amberColor, _greenColor, opts.lockRing);
        hatchRefs.statusMatRef.current.emissiveIntensity = 0.35 + opts.lockRing * 0.45;
      }
      if (hatchRefs.spillLightRef.current) {
        hatchRefs.spillLightRef.current.intensity = opts.spillLight * 4.4;
      }
      if (hatchRefs.spillConeMatRef.current) {
        hatchRefs.spillConeMatRef.current.opacity = opts.spillLight * 0.14;
      }

      if (sectionLightsRefs.section0Ref.current) {
        sectionLightsRefs.section0Ref.current.intensity = opts.sec0 * 1.65;
      }
      if (sectionLightsRefs.section1Ref.current) {
        sectionLightsRefs.section1Ref.current.intensity = opts.sec1 * 1.65;
      }
      if (sectionLightsRefs.section2Ref.current) {
        sectionLightsRefs.section2Ref.current.intensity = opts.sec2 * 1.65;
      }

      const avgSec = (opts.sec0 + opts.sec1 + opts.sec2) / 3;
      kitAssets.stripLightMat.emissiveIntensity = 0.18 + avgSec * 0.87;
      dofStrengthRef.current = opts.dofWeight;
      focusDistRef.current = opts.focusDist;
    };

    // Reduce Motion simple fade path (0.7s crisp fade instead of 8s orbital fly-in)
    if (reduceMotion) {
      const fadeProxy = { opacity: 0 };
      let swapped = false;
      const tl = gsap.timeline({
        onComplete: () => {
          tlRef.current = null;
          store.setCinematicFadeOpacity(0);
          store.setCinematicProgress(1);
          if (cinematicPhase === 'entering') {
            persp.position.copy(insideStartPos);
            persp.lookAt(insideLookEnd);
            applyVisualState({
              lockRing: 1,
              doorOpen: 0,
              spillLight: 0,
              sec0: 1,
              sec1: 1,
              sec2: 1,
              dofWeight: 0,
              focusDist: 10,
            });
            onTimelineComplete('entering', target.spawnPos, target.spawnYaw);
          } else {
            persp.position.copy(wideCameraPos);
            persp.lookAt(wideTargetPos);
            if (orbitRef.current) {
              orbitRef.current.target.copy(wideTargetPos);
            }
            applyVisualState({
              lockRing: 0,
              doorOpen: 0,
              spillLight: 0,
              sec0: 0,
              sec1: 0,
              sec2: 0,
              dofWeight: 1,
              focusDist: 14,
            });
            onTimelineComplete('exiting', target.spawnPos, target.spawnYaw);
          }
        },
      });

      tl.to(fadeProxy, {
        opacity: 1,
        duration: 0.3,
        ease: 'power1.inOut',
        onUpdate: () => store.setCinematicFadeOpacity(fadeProxy.opacity),
      });
      tl.call(() => {
        if (swapped) return;
        swapped = true;
        if (cinematicPhase === 'entering') {
          persp.position.copy(insideStartPos);
          persp.lookAt(insideLookEnd);
          applyVisualState({
            lockRing: 1,
            doorOpen: 0,
            spillLight: 0,
            sec0: 1,
            sec1: 1,
            sec2: 1,
            dofWeight: 0,
            focusDist: 10,
          });
        } else {
          persp.position.copy(wideCameraPos);
          persp.lookAt(wideTargetPos);
          applyVisualState({
            lockRing: 0,
            doorOpen: 0,
            spillLight: 0,
            sec0: 0,
            sec1: 0,
            sec2: 0,
            dofWeight: 1,
            focusDist: 14,
          });
        }
      });
      tl.to(fadeProxy, {
        opacity: 0,
        duration: 0.35,
        ease: 'power1.inOut',
        onUpdate: () => store.setCinematicFadeOpacity(fadeProxy.opacity),
      });

      tlRef.current = tl;
      return () => {
        tl.kill();
        tlRef.current = null;
        cinematicAudio.stopAll();
        useHabiForgeStore.getState().setCinematicFadeOpacity(0);
      };
    }

    if (cinematicPhase === 'entering') {
      const startCam = persp.position.clone();
      const startTarget = orbitRef.current
        ? orbitRef.current.target.clone()
        : wideTargetPos.clone();

      const p1 = hatchPos
        .clone()
        .addScaledVector(sideDir, -3.8)
        .addScaledVector(_upVec, 1.7)
        .addScaledVector(outDir, 4.6);
      const p2 = hatchPos.clone().addScaledVector(outDir, 1.48);
      const p2b = hatchPos.clone().addScaledVector(outDir, 1.05);
      const p3 = hatchPos.clone().lerp(insideStartPos, 0.76);
      const p4 = insideStartPos.clone();

      // Curve 1 (0-2s): Wide orbital arc around station with Earth below/behind
      const arcCurve = new THREE.CatmullRomCurve3(
        [
          startCam,
          wideTargetPos.clone().addScaledVector(sideDir, -10.5).addScaledVector(_upVec, 5.2).addScaledVector(inDir, 3.8),
          hatchPos.clone().addScaledVector(sideDir, -7.8).addScaledVector(_upVec, 3.4).addScaledVector(outDir, 3.4),
          p1.clone(),
        ],
        false,
        'catmullrom',
        0.45
      );

      // Curve 2 (2-4s): Approach docking port, slowing gracefully to standoff outside hatch
      const approachCurve = new THREE.CatmullRomCurve3(
        [
          p1.clone(),
          hatchPos.clone().addScaledVector(sideDir, -1.7).addScaledVector(_upVec, 0.75).addScaledVector(outDir, 3.1),
          hatchPos.clone().addScaledVector(sideDir, -0.45).addScaledVector(_upVec, 0.2).addScaledVector(outDir, 2.05),
          p2.clone(),
        ],
        false,
        'catmullrom',
        0.45
      );

      // Curve 3 (5.5-7s): Straight & smooth through the open hatch tunnel (zero wall collision)
      const tunnelCurve = new THREE.CatmullRomCurve3(
        [
          p2b.clone(),
          hatchPos.clone(),
          hatchPos.clone().addScaledVector(inDir, 1.15),
          hatchPos.clone().addScaledVector(inDir, 2.35),
          p3.clone(),
        ],
        false,
        'catmullrom',
        0.25
      );

      // Curve 4 (7-8s): Settle smoothly onto inside view's exact start pose
      const settleCurve = new THREE.CatmullRomCurve3(
        [
          p3.clone(),
          p3.clone().lerp(p4, 0.5),
          p4.clone(),
        ],
        false,
        'catmullrom',
        0.25
      );

      const anim = {
        t: 0,
        arcT: 0,
        approachT: 0,
        hoverT: 0,
        tunnelT: 0,
        settleT: 0,
        lockRing: 0,
        doorOpen: 0,
        spillLight: 0,
        sec0: 0,
        sec1: 0,
        sec2: 0,
        dofWeight: 1,
      };

      const tl = gsap.timeline({
        onUpdate: () => {
          const secTime = tl.time();
          const nowMs = performance.now();
          if (nowMs - lastProgressSyncRef.current > 35 || tl.progress() >= 0.999) {
            lastProgressSyncRef.current = nowMs;
            useHabiForgeStore.getState().setCinematicProgress(tl.progress());
          }

          if (secTime < 2.0) {
            const u = anim.arcT;
            arcCurve.getPointAt(u, _pos);
            arcCurve.getTangentAt(u, _tan);
            _lookAhead.copy(_pos).addScaledVector(_tan, 6.0);
            _look.copy(startTarget).lerp(hatchPos, Math.min(1, u * 0.75));
            _look.lerp(_lookAhead, 0.25 * Math.sin(u * Math.PI));
          } else if (secTime < 4.0) {
            const u = anim.approachT;
            approachCurve.getPointAt(u, _pos);
            approachCurve.getPointAt(Math.min(1, u + 0.16), _lookAhead);
            _look.copy(hatchPos).addScaledVector(inDir, 0.6 * u);
            _look.lerp(_lookAhead, 0.35 * (1 - u));
          } else if (secTime < 5.5) {
            const u = anim.hoverT;
            _pos.lerpVectors(p2, p2b, u);
            _look.copy(hatchPos).addScaledVector(inDir, 0.6 + 1.8 * u);
          } else if (secTime < 7.0) {
            const u = anim.tunnelT;
            tunnelCurve.getPointAt(u, _pos);
            const aheadU = Math.min(1, u + 0.22);
            tunnelCurve.getPointAt(aheadU, _lookAhead);
            if (aheadU >= 0.98) {
              _lookAhead.lerp(insideLookEnd, (u - 0.78) / 0.22);
            }
            _look.copy(_lookAhead).addScaledVector(inDir, 1.4);
          } else {
            const u = anim.settleT;
            settleCurve.getPointAt(u, _pos);
            _look.copy(_pos).addScaledVector(inDir, 3.5).lerp(insideLookEnd, u);
          }

          persp.position.copy(_pos);
          persp.lookAt(_look);

          applyVisualState({
            lockRing: anim.lockRing,
            doorOpen: anim.doorOpen,
            spillLight: anim.spillLight,
            sec0: anim.sec0,
            sec1: anim.sec1,
            sec2: anim.sec2,
            dofWeight: anim.dofWeight,
            focusDist: Math.max(2.0, _pos.distanceTo(hatchPos)),
          });
        },
        onComplete: () => {
          tlRef.current = null;
          persp.position.copy(insideStartPos);
          persp.lookAt(insideLookEnd);
          applyVisualState({
            lockRing: 1,
            doorOpen: 0,
            spillLight: 0,
            sec0: 1,
            sec1: 1,
            sec2: 1,
            dofWeight: 0,
            focusDist: 8,
          });
          useHabiForgeStore.getState().setCinematicProgress(1);
          onTimelineComplete('entering', target.spawnPos, target.spawnYaw);
        },
      });

      tl.call(() => cinematicAudio.playApproach(3.9), undefined, 0.05);
      tl.to(anim, { arcT: 1, duration: 2.0, ease: 'sine.inOut' }, 0);
      tl.to(anim, { approachT: 1, duration: 2.0, ease: 'power2.out' }, 2.0);
      tl.to(anim, { hoverT: 1, duration: 1.5, ease: 'sine.inOut' }, 4.0);
      tl.call(() => cinematicAudio.playHatchUnlock(), undefined, 4.0);
      tl.to(anim, { lockRing: 1, duration: 0.48, ease: 'power2.inOut' }, 4.0);
      tl.call(() => cinematicAudio.playAirEqualize(2.0), undefined, 4.45);
      tl.to(anim, { doorOpen: 1, spillLight: 1, duration: 1.0, ease: 'power2.inOut' }, 4.45);
      tl.to(anim, { dofWeight: 0, duration: 0.35, ease: 'power2.out' }, 5.35);
      tl.to(anim, { tunnelT: 1, duration: 1.5, ease: 'power1.inOut' }, 5.5);
      tl.to(anim, { spillLight: 0.25, duration: 1.0, ease: 'sine.out' }, 6.0);
      tl.to(anim, { settleT: 1, duration: 1.0, ease: 'power2.out' }, 7.0);
      tl.call(() => cinematicAudio.playLightRelay(0), undefined, 7.05);
      tl.to(anim, { sec0: 1, duration: 0.28, ease: 'power2.out' }, 7.05);
      tl.call(() => cinematicAudio.playLightRelay(1), undefined, 7.35);
      tl.to(anim, { sec1: 1, duration: 0.28, ease: 'power2.out' }, 7.35);
      tl.call(() => cinematicAudio.playLightRelay(2), undefined, 7.65);
      tl.to(anim, { sec2: 1, duration: 0.28, ease: 'power2.out' }, 7.65);

      tlRef.current = tl;
      return () => {
        tl.kill();
        tlRef.current = null;
        cinematicAudio.stopAll();
      };
    }

    // EXIT SEQUENCE (8.0s): Turn toward hatch -> pass through -> close it -> pull back to wide view
    const startCam = persp.position.clone();
    const startQuat = persp.quaternion.clone();

    const innerApproach = hatchPos.clone().addScaledVector(inDir, 2.25);
    const outStandoff = hatchPos.clone().addScaledVector(outDir, 1.75);
    const outObserve = hatchPos
      .clone()
      .addScaledVector(sideDir, -1.45)
      .addScaledVector(_upVec, 0.72)
      .addScaledVector(outDir, 3.4);

    // Safe internal route via center node [0,0,0] so camera never touches walls if user walked elsewhere
    const internalPts: THREE.Vector3[] = [startCam.clone()];
    if (startCam.distanceTo(insideStartPos) > 1.35) {
      const corridorMid = new THREE.Vector3(
        Math.abs(startCam.x) > Math.abs(startCam.z) ? startCam.x * 0.5 : 0,
        0,
        Math.abs(startCam.z) >= Math.abs(startCam.x) ? startCam.z * 0.5 : 0
      );
      internalPts.push(corridorMid);
      internalPts.push(insideStartPos.clone());
    }
    internalPts.push(innerApproach.clone());
    const exitTurnCurve = new THREE.CatmullRomCurve3(internalPts, false, 'catmullrom', 0.35);

    const exitTunnelCurve = new THREE.CatmullRomCurve3(
      [
        innerApproach.clone(),
        hatchPos.clone().addScaledVector(inDir, 1.15),
        hatchPos.clone(),
        outStandoff.clone(),
      ],
      false,
      'catmullrom',
      0.3
    );

    const exitCloseCurve = new THREE.CatmullRomCurve3(
      [
        outStandoff.clone(),
        hatchPos.clone().addScaledVector(sideDir, -0.6).addScaledVector(_upVec, 0.32).addScaledVector(outDir, 2.65),
        outObserve.clone(),
      ],
      false,
      'catmullrom',
      0.4
    );

    const exitPullbackCurve = new THREE.CatmullRomCurve3(
      [
        outObserve.clone(),
        hatchPos.clone().addScaledVector(sideDir, -6.4).addScaledVector(_upVec, 3.0).addScaledVector(outDir, 3.2),
        wideTargetPos.clone().addScaledVector(sideDir, -10.8).addScaledVector(_upVec, 5.4).addScaledVector(inDir, 2.4),
        wideCameraPos.clone(),
      ],
      false,
      'catmullrom',
      0.45
    );

    const anim = {
      turnT: 0,
      tunnelOutT: 0,
      closeDriftT: 0,
      pullbackT: 0,
      turnBlend: 0,
      lockRing: 1,
      doorOpen: 1,
      spillLight: 0.8,
      sec0: 1,
      sec1: 1,
      sec2: 1,
      dofWeight: 0,
    };

    const tl = gsap.timeline({
      onUpdate: () => {
        const secTime = tl.time();
        const nowMs = performance.now();
        if (nowMs - lastProgressSyncRef.current > 35 || tl.progress() >= 0.999) {
          lastProgressSyncRef.current = nowMs;
          useHabiForgeStore.getState().setCinematicProgress(tl.progress());
        }

        if (secTime < 2.0) {
          const u = anim.turnT;
          exitTurnCurve.getPointAt(u, _pos);
          exitTurnCurve.getPointAt(Math.min(1, u + 0.18), _lookAhead);
          _look.copy(_lookAhead).lerp(hatchPos, 0.45);
          _matLook.lookAt(_pos, _look, _upVec);
          _quatTarget.setFromRotationMatrix(_matLook);
          persp.position.copy(_pos);
          persp.quaternion.copy(startQuat).slerp(_quatTarget, anim.turnBlend);
        } else if (secTime < 3.6) {
          const u = anim.tunnelOutT;
          exitTunnelCurve.getPointAt(u, _pos);
          if (u < 0.72) {
            exitTunnelCurve.getPointAt(Math.min(1, u + 0.2), _lookAhead);
            _look.copy(_lookAhead).lerp(outObserve, u * 0.35);
          } else {
            // Smoothly swing gaze back toward hatch as we clear outside
            const backU = (u - 0.72) / 0.28;
            _lookAhead.copy(_pos).addScaledVector(outDir, 2.4);
            _look.lerpVectors(_lookAhead, hatchPos, backU * 0.75);
          }
          persp.position.copy(_pos);
          persp.lookAt(_look);
        } else if (secTime < 5.4) {
          const u = anim.closeDriftT;
          exitCloseCurve.getPointAt(u, _pos);
          _look.copy(hatchPos);
          persp.position.copy(_pos);
          persp.lookAt(_look);
        } else {
          const u = anim.pullbackT;
          exitPullbackCurve.getPointAt(u, _pos);
          _look.lerpVectors(hatchPos, wideTargetPos, Math.min(1, u * 1.15));
          persp.position.copy(_pos);
          persp.lookAt(_look);
        }

        applyVisualState({
          lockRing: anim.lockRing,
          doorOpen: anim.doorOpen,
          spillLight: anim.spillLight,
          sec0: anim.sec0,
          sec1: anim.sec1,
          sec2: anim.sec2,
          dofWeight: anim.dofWeight,
          focusDist: Math.max(2.5, _pos.distanceTo(secTime < 5.4 ? hatchPos : wideTargetPos)),
        });
      },
      onComplete: () => {
        tlRef.current = null;
        persp.position.copy(wideCameraPos);
        persp.lookAt(wideTargetPos);
        if (orbitRef.current) {
          orbitRef.current.target.copy(wideTargetPos);
        }
        applyVisualState({
          lockRing: 0,
          doorOpen: 0,
          spillLight: 0,
          sec0: 0,
          sec1: 0,
          sec2: 0,
          dofWeight: 1,
          focusDist: wideCameraPos.distanceTo(wideTargetPos),
        });
        useHabiForgeStore.getState().setCinematicProgress(1);
        onTimelineComplete('exiting', target.spawnPos, target.spawnYaw);
      },
    });

    tl.to(anim, { turnT: 1, duration: 2.0, ease: 'sine.inOut' }, 0);
    tl.to(anim, { turnBlend: 1, duration: 1.45, ease: 'power2.inOut' }, 0);
    tl.to(anim, { tunnelOutT: 1, duration: 1.6, ease: 'power1.inOut' }, 2.0);
    tl.call(() => cinematicAudio.playAirEqualize(1.5), undefined, 2.3);
    tl.to(anim, { dofWeight: 1, duration: 0.45, ease: 'power2.out' }, 2.75);
    tl.to(anim, { sec2: 0, duration: 0.25 }, 2.95);
    tl.to(anim, { sec1: 0, duration: 0.25 }, 3.2);
    tl.to(anim, { sec0: 0, duration: 0.25 }, 3.45);
    tl.to(anim, { closeDriftT: 1, duration: 1.8, ease: 'sine.inOut' }, 3.6);
    tl.to(anim, { doorOpen: 0, spillLight: 0, duration: 1.05, ease: 'power2.inOut' }, 3.65);
    tl.call(() => cinematicAudio.playHatchLockClose(), undefined, 4.72);
    tl.to(anim, { lockRing: 0, duration: 0.5, ease: 'power2.inOut' }, 4.72);
    tl.call(() => cinematicAudio.playApproach(2.5), undefined, 5.2);
    tl.to(anim, { pullbackT: 1, duration: 2.6, ease: 'power2.inOut' }, 5.4);

    tlRef.current = tl;
    return () => {
      tl.kill();
      tlRef.current = null;
      cinematicAudio.stopAll();
    };
  }, [
    cinematicPhase,
    cinematicHatchId,
    reduceMotion,
    layout,
    perspCamRef,
    orbitRef,
    hatchRefs,
    sectionLightsRefs,
    kitAssets,
    dofStrengthRef,
    focusDistRef,
    onTimelineComplete,
  ]);

  return null;
};
