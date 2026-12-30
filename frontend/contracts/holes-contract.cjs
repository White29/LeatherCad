const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHoleRow,holeRowParts,validHoleRow,DEFAULT_HOLE_ROW}=require('../.contract-build/core/holes.js');
const {newDocument}=require('../.contract-build/core/document.js');
const {decodeDocument,encodeDocument}=require('../.contract-build/core/document-codec.js');
const {strokeThicknessCm}=require('../.contract-build/core/units.js');
const {boundaryDistance,outlinePickDistance,lengthCm,hitOutlineIndex,offsetShape}=require('../.contract-build/core/geometry.js');
const {marqueeLayerIds}=require('../.contract-build/core/marquee.js');
const {knifeTrim}=require('../.contract-build/core/knife.js');
const {boundaryLimits}=require('../.contract-build/core/guides.js');
const near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol, a+' != '+b);
const midpoint=s=>[(s.coords[0]+s.coords[2])/2,(s.coords[1]+s.coords[3])/2];
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);

test('punch marks use exact physical dimensions; rows are horizontally centred and equally spaced',()=>{
  for(const kind of ['round','french','diamond']){
    const row=createHoleRow({kind,spacing_mm:4.25,count:4},[15,10]);
    const marks=holeRowParts(row);
    assert.equal(marks.length,4);assert.deepEqual(midpoint(row),[15,10]);
    for(let i=0;i<marks.length;i++){
      const mark=marks[i],c=midpoint(mark);near(c[0],15+(i-1.5)*.425);near(c[1],10);
      near(strokeThicknessCm(mark.thickness)*10,.2);
      if(kind==='round'){
        assert.equal(mark.type,'circle');assert.equal(mark.direction,'inside');
        near((mark.coords[2]-mark.coords[0])*10,1);near((mark.coords[3]-mark.coords[1])*10,1);
      }else if(kind==='french'){
        assert.equal(mark.type,'line');assert.equal(mark.direction,'center');near(lengthCm(mark)*10,2);
        const [x,y,a,b]=mark.coords;assert.ok(a>x&&b<y);near((b-y)/(a-x),-1);
      }else{
        assert.equal(mark.type,'polygon');assert.equal(mark.direction,'inside');
        const v=mark.vertices_cm;near(dist(v[0],v[2])*10,2.7);near(dist(v[1],v[3])*10,1.8);
        assert.ok(v[0][0]>v[2][0]&&v[0][1]<v[2][1]);
        near(v[0][1],v[3][1]);near(v[1][1],v[2][1]);
        for(let i=0;i<4;i++)near(dist(v[i],v[(i+1)%4]),dist(v[0],v[1]));
      }
    }
  }
});
test('a hole row is one validated serialized object; no phantom selection between marks',()=>{
  const row={...createHoleRow({kind:'round',spacing_mm:4,count:3},[15,10]),layer_id:3};
  const doc=newDocument(30,20);doc.objects=[row];
  assert.deepEqual(decodeDocument(encodeDocument(doc)).objects[0].hole_row,row.hole_row);
  near(lengthCm(row),3*Math.PI*.1);near(boundaryDistance(row,[15.05,10]),0);
  assert.ok(outlinePickDistance(row,[15.2,10])>.1);
  assert.equal(hitOutlineIndex([row],[15.05,10],.005,new Set()),0);
  assert.equal(hitOutlineIndex([row],[15.05,10],.005,new Set(),true),-1);
  assert.equal(hitOutlineIndex([row],[15.2,10],.005,new Set()),-1);
  assert.equal(knifeTrim(row,[],[15.05,10]),null);assert.throws(()=>offsetShape(row,2,false,2));
  assert.deepEqual([...marqueeLayerIds([14,9],[16,11],[row],new Set())],[3]);
  assert.deepEqual([...marqueeLayerIds([15.18,10.03],[15.22,9.97],[row],new Set())],[]);
  const x=boundaryLimits(row,'x');near(x[0],14.55);near(x[1],15.45);
  for(const bad of [{...row,hole_row:{...row.hole_row,count:1.5}},{...row,hole_row:{...row.hole_row,spacing_mm:0}},{...row,hole_row:{...row.hole_row,kind:'unknown'}},{...row,coords:[0,0,9,9]},{...row,is_contour:true}]){
    assert.throws(()=>decodeDocument(JSON.stringify({...doc,objects:[bad]})));
  }
  assert.ok(validHoleRow(DEFAULT_HOLE_ROW));assert.equal(validHoleRow({...DEFAULT_HOLE_ROW,count:1001}),false);
});

const {measureHolePath,holePathSpacing,uniformHolePlacements,layoutHolesOnContour}=require('../.contract-build/core/hole-layout.js');
const {newShape}=require('../.contract-build/core/document.js');
test('closed rectangular contours are sampled by perimeter length, include the seam exactly once and follow tangent',()=>{
  const shape={...newShape('rectangle',[2,3,12,8]),is_contour:true};
  const path=measureHolePath(shape);near(path.length_cm,30);assert.equal(path.closed,true);
  near(holePathSpacing(path,6),50);
  const pts=uniformHolePlacements(path,6);
  assert.deepEqual(pts.map(p=>p.position_cm),[[2,3],[7,3],[12,3],[12,8],[7,8],[2,8]]);
  assert.deepEqual(pts.map(p=>p.angle),[0,0,90,180,180,-90]);
  assert.equal(new Set(pts.map(p=>p.position_cm.join(','))).size,6);
  const row=layoutHolesOnContour(shape,'french',6),marks=holeRowParts(row);
  assert.equal(marks.length,6);
  for(let i=0;i<6;i++){near(dist(midpoint(marks[i]),pts[i].position_cm),0);near(lengthCm(marks[i]),.2);}
  const doc=newDocument(25,20);doc.objects=[row];
  assert.deepEqual(decodeDocument(encodeDocument(doc)).objects[0].hole_row,row.hole_row);
  // Moving the layer preserves the relative geometry and exact dimensions.
  const moved={...row,coords:row.coords.map((v,i)=>v+(i%2===0?2:3))};
  near(dist(midpoint(holeRowParts(moved)[0]),[4,6]),0);
  assert.deepEqual(moved.hole_row,row.hole_row);
});
test('rounded rectangles, rotated ellipses and polygons are sampled on their real nominal boundary',()=>{
  const cases=[
    {...newShape('rectangle',[1,2,11,8]),radii_cm:[1,.5,1.5,.75],angle:27},
    {...newShape('circle',[2,3,15,7]),angle:37},
    {...newShape('polygon',[2,2,12,10]),vertices_cm:[[2,2],[12,2],[12,6],[8,6],[8,10],[2,10]],radii_cm:[.5,.5,.5,.5,.5,.5]}
  ];
  for(const shape of cases){
    const path=measureHolePath(shape),pts=uniformHolePlacements(path,37);assert.equal(pts.length,37);
    for(const p of pts)assert.ok(boundaryDistance(shape,p.position_cm)<1e-7,JSON.stringify(p));
    const row=layoutHolesOnContour(shape,'diamond',37);
    assert.equal(holeRowParts(row).length,37);
    const doc=newDocument(40,40);doc.objects=[row];assert.deepEqual(decodeDocument(encodeDocument(doc)).objects[0].hole_row,row.hole_row);
    // Closed circle/rounded polygon lengths use the same true geometry.
    if(shape.type!=='circle')near(path.length_cm,lengthCm(shape),1e-7);
  }
  // An eccentric ellipse must have equal arc length, not equal central angles.
  const ellipse=newShape('circle',[0,0,10,2]),path=measureHolePath(ellipse),pts=uniformHolePlacements(path,12);
  const theta=pts.map(p=>{const [x,y]=p.position_cm;return (Math.atan2(y-1,(x-5)/5)+2*Math.PI)%(2*Math.PI);});
  const arc=(a,b)=>{let sum=0;const n=4000,h=(b-a)/n;for(let i=0;i<n;i++){const t=a+(i+.5)*h;sum+=Math.hypot(5*Math.sin(t),Math.cos(t))*h;}return sum;};
  for(let i=0;i<theta.length;i++)near(arc(theta[i],i===theta.length-1?2*Math.PI:theta[i+1]),path.length_cm/12,1e-6);
});
test('open cut contours include both endpoints and use midpoint for one mark',()=>{
  const shape={...newShape('polyline',[2,2,8,7]),vertices_cm:[[2,2],[8,2],[8,7]],is_contour:true};
  const path=measureHolePath(shape);assert.equal(path.closed,false);near(path.length_cm,11);
  near(holePathSpacing(path,3),55);
  assert.deepEqual(uniformHolePlacements(path,3).map(p=>p.position_cm),[[2,2],[7.5,2],[8,7]]);
  assert.deepEqual(uniformHolePlacements(path,1).map(p=>p.position_cm),[[7.5,2]]);
  const row=layoutHolesOnContour(shape,'round',1);assert.equal(row.hole_row.spacing_mm,0);
  const doc=newDocument(30,20);doc.objects=[row];
  assert.deepEqual(decodeDocument(encodeDocument(doc)).objects[0].hole_row,row.hole_row);
  assert.equal(holePathSpacing(path,0),null);
  const bad={...row,hole_row:{...row.hole_row,placements:[]}};
  assert.throws(()=>decodeDocument(JSON.stringify({...doc,objects:[bad]})));
});
