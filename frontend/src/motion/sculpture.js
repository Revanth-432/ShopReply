/* Original five-piece reply sculpture. Each mesh uses a shared profile with a convex
   top, rolled lip, machined waist and underside. All dimensions are in model space. */
export function makeStudio(canvas){
 const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'low-power'})
 if(!gl)return null
 const program=gl.createProgram(),buffers=[],vaos=[]
 function stage(kind,src){
   const shader=gl.createShader(kind)
   gl.shaderSource(shader,src)
   gl.compileShader(shader)
   if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
   gl.attachShader(program,shader)
   gl.deleteShader(shader)
 }
 stage(gl.VERTEX_SHADER,`#version 300 es
 precision highp float;
 layout(location=0) in vec3 pos;
 layout(location=1) in vec3 normal;
 uniform vec3 rotation, offset;
 uniform vec2 screen,center;
 uniform float radius;
 out vec3 N,P,coord;
 mat2 turn(float t){return mat2(cos(t),sin(t),-sin(t),cos(t));}
 vec3 rotate(vec3 v){
   v.xz=turn(rotation.y)*v.xz;
   v.yz=turn(rotation.x)*v.yz;
   v.xy=turn(rotation.z)*v.xy;
   return v;
 }
 void main(){
   coord=pos+offset;
   P=rotate(coord);
   N=rotate(normal);
   float w=1.-P.z*.095;
   gl_Position=vec4((center*2.-1.)*vec2(1.,-1.)*w+P.xy*2.*radius/screen,-P.z*.14,w);
 }`)
 stage(gl.FRAGMENT_SHADER,`#version 300 es
 precision highp float;
 in vec3 N,P,coord;
 uniform vec3 pigment;
 uniform float metal,lightShift,occlusion;
 out vec4 color;
 float noise(vec2 p){
   vec3 p3=fract(p.xyx*.1031);
   p3+=dot(p3,p3.yzx+33.33);
   return fract((p3.x+p3.y)*p3.z);
 }
 float strip(float a,float from,float to,float softness){
   return smoothstep(from-softness,from+softness,a)*(1.-smoothstep(to-softness,to+softness,a));
 }
 void main(){
   vec3 n=normalize(N);
   vec3 v=normalize(vec3(0,0,10.52)-P);
   vec3 r=reflect(-v,n);
   float nv=max(dot(n,v),0.);
   float rim=pow(1.-nv,3.);
   float u=r.x+.29*r.y+lightShift;
   float y=r.y-.12*r.x;
   float big=strip(u,-1.1,-.32,.21)*smoothstep(-.64,.67,y);
   float soft=strip(u,.47,1.15,.29)*(1.-smoothstep(-.54,.65,y));
   float ceiling=smoothstep(.4,.98,y);
   float bounce=strip(y,-1.1,-.66,.19);
   float dark=strip(u,.18,.55,.16);
   float rail=strip(y,-.69,-.56,.065);
   float cut=strip(u,-.83,-.74,.048)*strip(y,-.61,.55,.13);
   float grain=noise(gl_FragCoord.xy)-.5;
   float brush=noise(floor(vec2(coord.x*7.,coord.y*960.+sin(coord.x*.8)*35.)))-.5;
   float film=grain*.023+brush*.015*metal;
   vec3 key=normalize(vec3(-.68,.85,.65));
   float lambert=dot(n,key)*.5+.5;
   float glow=pow(max(0.,dot(r,key)),13.);
   float edge=pow(max(0.,dot(r,normalize(vec3(.63,.72,-.27)))),24.);
   vec3 base=pigment*(.39+.72*lambert);
   vec3 env=pigment*(.46+.39*lambert+big*.26+soft*.28+ceiling*.24+bounce*.21-dark*.24);
   vec3 result=mix(base,env,metal);
   result+=mix(vec3(1.),vec3(1.,.79,.56),metal)*
      (glow*.155+edge*.26+big*.065+ceiling*.05+soft*.03+cut*.15+rail*.11*metal);
   result+=rim*(.19+big*.24+bounce*.25);
   result*=occlusion;
   result+=film;
   color=vec4(result,1.);
 }`)
 gl.linkProgram(program)
 if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
 gl.useProgram(program)
 const U=Object.fromEntries('rotation offset screen center radius pigment metal occlusion lightShift'.split(' ').map(k=>[k,gl.getUniformLocation(program,k)]))
 gl.enable(gl.DEPTH_TEST)
 gl.depthFunc(gl.LEQUAL)
 const subtract=(a,b)=>a.map((n,i)=>n-b[i])
 function cross(a,b){
   const c=[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
   const len=Math.hypot(...c)||1
   return c.map(n=>n/len)
 }
 function mesh(profile,round=false){
   const count=round?48:152
   const vertices=[],idx=[]
   const rings=profile.map(([s,z])=>Array.from({length:count},(_,i)=>{
     const t=i*2*Math.PI/count,x=Math.cos(t),y=Math.sin(t)
     if(round)return [x*s,y*s,z]
     const arc=Math.atan2(Math.sin(t+2.215),Math.cos(t+2.215))
     const tail=(.337*Math.exp(-Math.pow(arc/.163,2))+.058*Math.exp(-Math.pow(arc/.26,2)))*Math.min(1,Math.pow(s/.934,4))
     const q=Math.pow(Math.abs(x)**2.34+Math.abs(y)**2.34,-1/2.34)
     return [(x*q-tail*.63)*s,(y*q*.752-tail*.92)*s,z]
   }))
   const last=rings.length-1
   rings.forEach((ring,k)=>ring.forEach((p,i)=>{
     const next=(i+1)%count,prev=(i+count-1)%count
     const n=cross(subtract(ring[next],ring[prev]),subtract(rings[Math.min(last,k+1)][i],rings[Math.max(0,k-1)][i]))
     vertices.push(...p,...n.map(v=>-v))
     if(k<last){
       const a=k*count+i,b=k*count+next
       idx.push(a,a+count,b,b,a+count,b+count)
     }
   }))
   const vao=gl.createVertexArray()
   vaos.push(vao)
   gl.bindVertexArray(vao)
   for(const [target,data] of [[gl.ARRAY_BUFFER,new Float32Array(vertices)],[gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(idx)]]){
     const buf=gl.createBuffer()
     buffers.push(buf)
     gl.bindBuffer(target,buf)
     gl.bufferData(target,data,gl.STATIC_DRAW)
   }
   for(let n=0;n<2;n++){gl.enableVertexAttribArray(n);gl.vertexAttribPointer(n,3,gl.FLOAT,false,24,n*12)}
   return {vao,count:idx.length}
 }
 const cap=mesh([[.0001,.157],[.25,.153],[.43,.145],[.54,.136],[.64,.125],[.72,.112],[.78,.1],[.82,.092],[.85,.084],[.91,.056],[.949,.026],[.975,-.006],[.992,-.042],[1,-.088],[1,-.12],[.995,-.136],[.979,-.145],[.94,-.145],[.001,-.145]])
 const base=mesh([[.001,.102],[.94,.102],[.986,.102],[.997,.096],[1,.083],[.997,.048],[.986,.008],[.96,-.036],[.915,-.074],[.86,-.096],[.74,-.12],[.45,-.136],[.001,-.145]])
 const disc=mesh([[.001,.03],[.94,.03],[.967,.03],[.98,.021],[.985,.011],[.985,-.01],[.98,-.021],[.968,-.03],[.945,-.03],[.001,-.03]])
 const collar=mesh([[.0001,.008],[.105,.008],[.116,.006],[.122,0],[.125,-.014],[.119,-.031],[.001,-.032]],true)
 const stud=mesh([[.0001,.029],[.054,.027],[.084,.023],[.098,.018],[.104,.01],[.105,.004],[.101,-.007],[.0001,-.009]],true)
 // Alignment pins sit inside the closed stack. Reveal their shafts only in the cutaway.
 const pin=mesh([[.0001,.08],[.03,.08],[.036,.074],[.036,.048],[.032,.043],[.018,.042],[.018,-.077],[.015,-.08],[.0001,-.08]],true)
 const washer=mesh([[.025,.004],[.027,.013],[.037,.015],[.054,.013],[.057,.008],[.057,0],[.025,0],[.025,.004]],true)
 const copper=[.832,.468,.283,.95],cream=[.921,.876,.805,.09],dark=[.235,.181,.156,.27],brass=[.95,.651,.39,1],coal=[.093,.07,.056,.1]
 const palettes=[[copper,brass,coal,brass,copper,cream],[cream,brass,dark,brass,cream,copper],[dark,copper,coal,copper,dark,brass]]
 function part(m,material,z,shade=1,x=0,y=0){
   gl.uniform3f(U.offset,x,y,z)
   gl.uniform3f(U.pigment,...material.slice(0,3))
   gl.uniform1f(U.metal,material[3])
   gl.uniform1f(U.occlusion,shade)
   gl.bindVertexArray(m.vao)
   gl.drawElements(gl.TRIANGLES,m.count,gl.UNSIGNED_SHORT,0)
 }
 function draw({x,y,size,rx,ry,rz,open=0,light=0,finish=0}){
   const c=palettes[finish]
   gl.uniform2f(U.center,x,y)
   gl.uniform1f(U.radius,size*.5)
   gl.uniform3f(U.rotation,rx,ry,rz)
   gl.uniform1f(U.lightShift,light)
   const z=.243+open*1.42
   part(cap,c[0],z)
   part(disc,c[1],.065+open*.745,.92)
   part(disc,c[2],0,.82)
   part(disc,c[3],-.065-open*.745,.87)
   part(base,c[4],-.2-open*1.42,.88+.08*open)
   if(open>.34){
     const gap=open*.745
     for(const dx of [-.71,.71]){
       part(pin,brass,gap*.54,.95,dx,-.02)
       part(pin,brass,-gap*.54,.91,dx,-.02)
       part(washer,brass,.031,.98,dx,-.02)
       part(washer,coal,.096+gap,.81,dx,-.02)
       part(washer,coal,-.034-gap,.85,dx,-.02)
     }
   }
   for(const x of [-.34,0,.34]){
     const face=z+.157-x*x*.107
     part(collar,finish===1?brass:coal,face,.91,x)
     part(stud,c[5],face+.01,1,x)
   }
 }
 return {
  resize(w,h,dpr){
   canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)
   gl.viewport(0,0,canvas.width,canvas.height)
   gl.uniform2f(U.screen,w,h)
  },
  render(items){
   gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
   items.forEach((item,i)=>{if(i)gl.clear(gl.DEPTH_BUFFER_BIT); draw(item)})
  },
  dispose(){buffers.forEach(b=>gl.deleteBuffer(b));vaos.forEach(v=>gl.deleteVertexArray(v));gl.deleteProgram(program)}
 }
}
