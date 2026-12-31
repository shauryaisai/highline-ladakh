/* Final picture: camera motion blur, gentle colour grade and vignette, all in one pass. Owned by the lead. */
'use strict';
class Post {
  constructor() {
    this.rt = null; this.prev = new THREE.Matrix4(); this.vp = new THREE.Matrix4(); this.back = new THREE.Matrix4(); this.has = false;
    this.u = { tex: { value: null }, dep: { value: null }, back: { value: this.back }, amt: { value: 0 }, near: { value: .06 }, far: { value: 4000 }, chase: { value: 0 }, asp: { value: 1 }, dark: { value: 0 }, day: { value: 1 } };
    const m = new THREE.ShaderMaterial({ uniforms: this.u, depthTest: false, depthWrite: false, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: `varying vec2 v;uniform sampler2D tex,dep;uniform mat4 back;uniform float amt,near,far,chase,asp,dark,day;
        vec3 tap(vec2 q){vec3 k=texture2D(tex,q).rgb;float m=max(k.r,max(k.g,k.b));return k*(m>1.6?(1.6+(m-1.6)/(1.+(m-1.6)*.7))/m:1.);} // soft limit for glare
        float metres(float d){return near*far/(far-d*(far-near));}
        /* 1 = scenery, 0 = the bike and rider, which move with the camera and must stay sharp */
        float scenery(vec2 p){float z=metres(texture2D(dep,p).r);float s=smoothstep(1.25,1.7,z);
          vec2 q=(p-vec2(.5,.36))*vec2(asp,1.);return mix(s,1.-(1.-smoothstep(.24,.36,length(q*vec2(1.25,.8))))*(1.-smoothstep(8.,10.,z)),chase);}
        void main(){float d=texture2D(dep,v).r;vec4 p=back*vec4(vec3(v,d)*2.-1.,1.);vec2 vel=(v-(p.xy/p.w*.5+.5))*amt;
          float l=length(vel);vel*=min(1.,.045/max(l,1e-5));vec3 c=tap(v);float w=1.,me=scenery(v);
          if(l>.0006&&me>.01){float j=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))))-.5;
            for(int i=0;i<8;i++){vec2 q=v+vel*((float(i)+.5+j)/8.-.5);float k=scenery(q)*me;c+=tap(q)*k;w+=k;}}
          c/=w;
          float g=dot(c,vec3(.25,.62,.13));float blue=smoothstep(.0,.35,(max(c.b,c.g)-c.r)/max(g,.02));
          c=mix(vec3(g),c,mix(.90,mix(.76,.62,blue),day));                              // day: dusty and muted, blues most
          c*=mix(mix(vec3(.90,.97,1.10),vec3(1.05,1.0,.93),smoothstep(.02,.55,g)),vec3(.95,.915,.86),day);          // cool shade, warm light
          c=mix(c,c*c*1.55/(c+.32),mix(.42,.24,day)*(1.-dark));                                      // deeper shadows
          vec2 e=(v-.5)*vec2(1.,.85);c*=1.-.62*smoothstep(.12,.62,dot(e,e)*1.7);
          gl_FragColor=vec4(max(c,0.),1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
    this.scene = new THREE.Scene(); const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); q.frustumCulled = false; this.scene.add(q); this.cam = new THREE.Camera();
  }
  size(r) {
    const s = r.getDrawingBufferSize(new THREE.Vector2()); if (this.rt && this.rt.width === s.x && this.rt.height === s.y) return;
    if (this.rt) { this.rt.depthTexture.dispose(); this.rt.dispose(); }
    this.rt = new THREE.WebGLRenderTarget(s.x, s.y, { type: THREE.HalfFloatType, samples: this.samples || 4, depthTexture: new THREE.DepthTexture(s.x, s.y, THREE.UnsignedIntType) }); this.u.tex.value = this.rt.texture; this.u.dep.value = this.rt.depthTexture;
  }
  /* o: {dt, blur 0..1, chase, night} */
  render(r, scene, camera, o) {
    this.size(r); camera.updateMatrixWorld(); r.setRenderTarget(this.rt); r.render(scene, camera); r.setRenderTarget(null);
    this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); if (!this.has) { this.prev.copy(this.vp); this.has = true; }
    this.back.copy(this.vp).invert().premultiply(this.prev); this.prev.copy(this.vp);
    this.u.amt.value = o.blur * Math.min(1.6, .0165 / Math.max(.004, o.dt)); this.u.near.value = camera.near; this.u.far.value = camera.far; this.u.chase.value = o.chase ? 1 : 0; this.u.asp.value = camera.aspect; this.u.dark.value = o.time === 2 ? 1 : 0; this.u.day.value = o.time === 0 ? 1 : 0; r.render(this.scene, this.cam);
  }
  cut() { this.has = false; } // after a camera jump: no smear
}
