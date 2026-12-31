'use strict';
/* ---------- lighter shading for phones ----------
   One switch for every lit material. 0: full shading. 1: full light, four shadow reads instead of seventeen.
   2 (lite): also one small highlight and a two-colour sky light in place of the blurred sky picture.
   3 (min): also no bump maps and a plainer sky and water. Must load before any material is made. */
const Lite = window.Lite = (() => {
  const C = THREE.ShaderChunk, FLAGS = [{}, { HL_TAP: '' }, { HL_TAP: '', HL_LITE: '' }, { HL_TAP: '', HL_LITE: '', HL_MIN: '' }], live = new Set(), P = THREE.MeshStandardMaterial.prototype;
  const o = { level: 0 }, defs = d => d && Object.assign({}, d, FLAGS[o.level]);
  // each material reads its switches at the moment its shader is built
  Object.defineProperty(P, 'defines', { configurable: true, get() { return defs(this._defs); }, set(v) { this._defs = v; if (!this._seen) { this._seen = true; live.add(window.WeakRef ? new WeakRef(this) : { deref: () => this }); } } });

  C.common += '\n#ifdef HL_LITE\n#undef USE_CLEARCOAT\n#undef USE_CLEARCOATMAP\n#undef USE_CLEARCOAT_NORMALMAP\n#undef USE_CLEARCOAT_ROUGHNESSMAP\n#undef USE_SHEEN\n#undef USE_ANISOTROPY\n#endif\n';
  C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.replace('#if defined( SHADOWMAP_TYPE_PCF )', `#if defined( HL_TAP )
      { vec2 tp = shadowCoord.xy * shadowMapSize - .5, tf = fract( tp ), t0 = ( floor( tp ) + .5 ) / shadowMapSize, t1 = t0 + 1. / shadowMapSize;
      shadow = mix( mix( texture2DCompare( shadowMap, t0, shadowCoord.z ), texture2DCompare( shadowMap, vec2( t1.x, t0.y ), shadowCoord.z ), tf.x ),
        mix( texture2DCompare( shadowMap, vec2( t0.x, t1.y ), shadowCoord.z ), texture2DCompare( shadowMap, t1, shadowCoord.z ), tf.x ), tf.y ); }
    #elif defined( SHADOWMAP_TYPE_PCF )`);
  C.envmap_physical_pars_fragment = `#if defined( HL_LITE ) && defined( USE_ENVMAP )
    uniform vec3 hlUp, hlDn;
    vec3 getIBLIrradiance( const in vec3 n ) { return PI * envMapIntensity * mix( hlDn, hlUp, dot( n, viewMatrix[ 1 ].xyz ) * .5 + .5 ); }
    vec3 getIBLRadiance( const in vec3 v, const in vec3 n, const in float r ) { float w = .12 + r; return envMapIntensity * mix( hlDn, hlUp, smoothstep( - w, w, dot( reflect( - v, n ), viewMatrix[ 1 ].xyz ) ) ); }
  #else\n` + C.envmap_physical_pars_fragment + '\n#endif';
  C.lights_physical_pars_fragment += `
  #ifdef HL_LITE
    void hlDirect( const in IncidentLight L, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 cn, const in PhysicalMaterial m, inout ReflectedLight o ) {
      vec3 e = saturate( dot( n, L.direction ) ) * L.color; o.directDiffuse += e * m.diffuseColor * RECIPROCAL_PI;
      if ( m.roughness < .8 ) { vec3 h = normalize( L.direction + v ); float nh = saturate( dot( n, h ) ), lh = saturate( dot( L.direction, h ) ), a = m.roughness * m.roughness, d = nh * nh * ( a * a - 1. ) + 1.0001;
        o.directSpecular += e * m.specularColor * ( a * a * RECIPROCAL_PI / ( d * d * max( .1, lh * lh ) * ( m.roughness * 4. + 2. ) ) ); } }
    void hlIndirect( const in vec3 rad, const in vec3 irr, const in vec3 cr, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 cn, const in PhysicalMaterial m, inout ReflectedLight o ) {
      float f = 1. - saturate( dot( n, v ) ); f *= f; f *= f * ( 1. - m.roughness );
      o.indirectSpecular += rad * ( m.specularColor * ( 1. - .35 * m.roughness ) + f * .8 ); o.indirectDiffuse += irr * RECIPROCAL_PI * m.diffuseColor * .96; }
    #undef RE_Direct
    #define RE_Direct hlDirect
    #undef RE_IndirectSpecular
    #define RE_IndirectSpecular hlIndirect
  #endif`;
  C.normal_fragment_maps = '#ifndef HL_MIN\n' + C.normal_fragment_maps + '\n#endif';

  o.set = level => { if (o.level === level) return; o.level = level; for (const r of live) { const m = r.deref(); if (m) m.needsUpdate = true; else live.delete(r); } };
  return o;
})();
