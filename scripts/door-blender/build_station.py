"""Blender 5.3. Repeated sectors, in station units (5 m). +Z faces Sgr A*."""
import bpy
import math
from pathlib import Path
from mathutils import Vector

root = Path(__file__).resolve().parent
output = root / 'out' / 'meridian'
# Historical recipe for a new project only. Never reset a running MCP session.
if bpy.app.background or bpy.data.filepath or bpy.data.is_dirty or bpy.data.objects:
    raise RuntimeError("Use Blender MCP with a fresh empty project")
if any((output / name).exists() for name in ("station.blend", "station.glb")):
    raise FileExistsError("Edit the existing station.blend via Blender MCP")
output.mkdir(parents=True, exist_ok=True)


def finish(name, rgb, metal=0.0, glow=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*rgb, 1)
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Roughness"].default_value = .38
    shader.inputs["Emission Color"].default_value = (*rgb, 1)
    shader.inputs["Emission Strength"].default_value = glow
    return mat


alloy = finish("Satin alloy", (.34,.44,.54), .48, .15)
carbon = finish("Ceramic", (.044,.076,.118), .26, .18)
brass = finish("Copper", (.78,.31,.08), .64, .18)
blue = finish("Service", (.11,.60,.91), glow=1.65)
amber = finish("Guide", (1,.51,.16), glow=1.12)
pieces = []


def box(x, y, z, width, height, depth, mat, bevel=0, yaw=0, tilt=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x,-z,y))
    obj = bpy.context.object
    obj.dimensions = width, depth, height
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.rotation_euler = (tilt,0,yaw)
    if bevel:
        mod = obj.modifiers.new('Chamfer','BEVEL')
        mod.width = bevel
        mod.segments = 1
        bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.data.materials.append(mat)
    pieces.append(obj)
    return obj


def brace(a,b,side,mat):
    start,end = (Vector((x,-z,y)) for x,y,z in [a,b])
    obj = box(0,0,0,side,(end-start).length,side,mat)
    obj.location = (start+end)*.5
    obj.rotation_euler = (end-start).to_track_quat('Z','Y').to_euler()


def sector(name, repeats):
    bpy.ops.object.select_all(action='DESELECT')
    for item in pieces:
        item.select_set(True)
    bpy.context.view_layer.objects.active = pieces[0]
    bpy.ops.object.join()
    mesh = bpy.context.object
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    mesh.name = name
    mesh["copies"] = repeats
    mesh.data.calc_loop_triangles()
    print(name, len(mesh.data.loop_triangles)*repeats, "triangles")
    pieces.clear()
    return mesh


# One pressure rail bay. Its posts straddle the forward sightline by half a pitch.
n = 48
r = 2.35
a = math.pi/n
box(0,.012,r-.01,.074,.024,.085,carbon,.005)
box(0,.029,r,.048,.016,.054,alloy,.003)
box(0,.10,r,.027,.15,.031,carbon,.003)
box(0,.108,r-.016,.014,.102,.003,alloy)
box(0,.12,r-.018,.004,.044,.002,blue)
brace((0,.024,r-.042),(0,.098,r-.008),.012,alloy)
for y in (.094,.176):
    box(0,y,r,.047,.025,.04,alloy,.004)
    box(0,y,r-.021,.025,.009,.003,brass)
for y,dep,h,mat in [(.094,.01,.011,carbon),(.175,.024,.018,carbon),(.186,.018,.004,alloy),(.178,.026,.002,amber)]:
    box(r*math.sin(a)*math.cos(a),y,r*math.cos(a)**2,2*r*math.sin(a),h,dep,mat,yaw=a)
# Removable deck plate, guide channels, warning ticks and countersunk latches.
box(0,.003,2.104,.236,.006,.36,carbon,.002)
box(0,.007,2.127,.209,.003,.258,alloy)
box(0,.009,2.127,.197,.002,.245,carbon)
for x in (-.086,.086):
    for z in (2.023,2.232):
        box(x,.011,z,.008,.002,.008,alloy,yaw=.785)
box(0,.011,2.19,.071,.003,.011,alloy)
box(0,.007,1.965,.167,.003,.007,blue)
for i in range(-2,3):
    box(.021*i,.011,2.07,.009,.002,.044,brass,yaw=-.5)
rail = sector('Gallery', n)

# Pressure collars and service trusses around the toroidal habitat.
for i in range(12):
    t = math.tau*i/12
    box(0,-2.2+.422*math.cos(t),7+.422*math.sin(t),.085,.045,.229,
        alloy if i%3 else brass,tilt=-t)
box(0,-1.747,7,.21,.07,.195,carbon,.015)
box(0,-1.707,7,.126,.02,.036,amber)
box(0,-2.19,7.456,.23,.24,.09,carbon,.018)
for h in (-.055,0,.055):
    box(0,-2.19+h,7.505,.158,.018,.016,blue)
# Cooling louvres and a shallow service ledge on the hub.
box(0,-.405,1.069,.206,.25,.066,carbon)
for y in (-.35,-.405,-.46):
    box(0,y,1.11,.18,.02,.031,alloy)
brace((0,-.23,2.23),(0,-.79,1.024),.045,alloy)
brace((0,-.235,1.57),(0,-.63,1.42),.033,brass)
# A service pod bridges consecutive pressure collars.
a = math.pi / 24
def bay(y, radius, length, height, depth, material, bevel=0):
    box(radius*math.sin(a), y, radius*math.cos(a), length, height, depth,
        material, bevel, yaw=a)
bay(-1.824, 7, 1.49, .143, .43, alloy, .048)
bay(-1.752, 7, 1.06, .035, .32, carbon, .012)
bay(-1.729, 7, .61, .014, .035, blue)
bay(-2.06, 7.39, 1.57, .14, .135, alloy, .026)
bay(-2.385, 7.37, 1.57, .17, .145, alloy, .026)
bay(-2.55, 7.12, 1.36, .16, .31, carbon, .03)
bay(-2.605, 7.25, .82, .026, .064, brass)
bay(-2.2, 7.419, 1.51, .125, .041, carbon)
for i in range(-4,5):
    angle = a + .022*i
    box(7.45*math.sin(angle), -2.19, 7.45*math.cos(angle), .094, .052, .025,
        amber if (i+1)%4 else blue, yaw=angle)
collar = sector('Habitat', 24)

# One radial load path between hub, habitat and a pivoting radiator.
for side in (-1, 1):
    x = side*.154
    for y in (-2.02,-2.38):
        box(x,y,3.84,.066,.067,5.94,alloy)
    for i in range(10):
        z = 1.02+i*.559
        y1, y2 = (-2.02,-2.38) if i%2 else (-2.38,-2.02)
        brace((x,y1,z),(x,y2,z+.559),.044,alloy if i%3 else brass)
    for z in (1.24, 3.72, 6.46):
        box(x,-2.2,z,.126,.48,.11,carbon,.018)
        box(x,-1.95,z,.107,.025,.04,blue)
    for z in (7.85,9.0,10.15):
        box(side*.47,-2.175,z,.902,.046,.046,alloy)
    for i in range(10):
        box(side*.48,-2.185,7.72+i*.28,.72,.021,.012,brass)
for z in (1.04,6.69,7.42):
    box(0,-2.2,z,.57,.62,.48,alloy,.06)
    box(0,-1.88,z,.34,.044,.19,carbon,.018)
    box(0,-1.854,z,.22,.012,.037,amber)
truss = sector('Truss', 4)

# Export only prototypes. Linked instances in the source show the assembled design.
bpy.ops.export_scene.gltf(filepath=str(output/'station.glb'),export_format='GLB',
    export_extras=True, export_yup=True, export_texcoords=False, export_animations=False)
for proto in (rail,collar,truss):
    for i in range(proto["copies"]):
        obj = proto if not i else proto.copy()
        if i:
            bpy.context.collection.objects.link(obj)
        obj.rotation_euler.z = math.tau*(i+.5)/proto["copies"]
bpy.ops.wm.save_as_mainfile(filepath=str(output/'station.blend'))
