"""Blender 5.3. Repeated sectors, in station units (5 m). +Z faces Sgr A*."""
import bpy
import math
from pathlib import Path
from mathutils import Vector

root = Path(__file__).resolve().parent
output = root / 'out'
output.mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)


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
collar = sector('Habitat', 24)

# Export only prototypes. Linked instances in the source show the assembled design.
bpy.ops.export_scene.gltf(filepath=str(output/'station.glb'),export_format='GLB',
    export_extras=True, export_yup=True, export_texcoords=False, export_animations=False)
for proto in (rail,collar):
    for i in range(proto["copies"]):
        obj = proto if not i else proto.copy()
        if i:
            bpy.context.collection.objects.link(obj)
        obj.rotation_euler.z = math.tau*(i+.5)/proto["copies"]
bpy.ops.wm.save_as_mainfile(filepath=str(output/'station.blend'))
