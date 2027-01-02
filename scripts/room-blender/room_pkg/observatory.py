"""Fittings for the study, in room coordinates (metres)."""
import math

from .utils import (add_box, add_cylinder, add_cylinder_between, add_lathe,
                    add_sphere, add_torus, add_tube, local_pt)


def workstation(mats, S):
    def put(obj):
        S("Hotspot_Desk_About", obj)

    def box(name, center, size, key, edge=0):
        put(add_box(name, center, size, mats[key], bevel=edge, bevel_segs=2))

    # A recessed, wood-sided monitor on a brass pivot. Keep the glass plane clear.
    box("Monitor_Shoe", (-2.04, .770, -3.14), (.256, .015, .18), "wood_dark", .005)
    box("Monitor_Foot", (-2.04, .781, -3.14), (.222, .009, .145), "brass", .003)
    box("Monitor_Yoke", (-2.04, .91, -3.18), (.065, .25, .031), "steel", .008)
    box("Monitor_Hinge", (-2.04, 1.03, -3.16), (.128, .104, .048), "brass", .011)
    box("Monitor_Shell", (-2.04, 1.067, -3.141), (.692, .42, .042), "wood_dark", .012)
    box("Monitor_Frame", (-2.04, 1.07, -3.119), (.663, .393, .006), "iron", .002)
    box("Monitor_Inlay", (-2.04, .866, -3.119), (.64, .002, .002), "brass")
    box("Camera", (-2.04, 1.284, -3.136), (.065, .022, .028), "iron", .005)
    put(add_cylinder_between("Lens", (-2.04, 1.284, -3.123), (-2.04, 1.284, -3.118),
                             .008, .006, mats["steel"], segs=12))
    for x in (-2.30, -2.28, -2.26):
        box("Control_Key", (x, .866, -3.116), (.012, .005, .006), "gilt", .002)
    # A ventilated tower on feet in the open left bay of the desk.
    for x in (-2.42, -2.28):
        for z in (-2.96, -2.60):
            box("Case_Foot", (x, .012, z), (.035, .024, .038), "iron", .004)
    box("Case", (-2.35, .238, -2.78), (.20, .428, .44), "iron", .012)
    box("Case_Fascia", (-2.35, .238, -2.556), (.176, .405, .012), "graphite", .004)
    for i in range(11):
        box("Case_Slat", (-2.42 + .014*i, .223, -2.547), (.006, .326, .008), "wood_light", .001)
    put(add_cylinder_between("Power", (-2.35, .413, -2.55), (-2.35, .413, -2.544),
                             .013, .013, mats["gilt"], segs=12))
    # Inclined document rack at the rear, out of the landing area of the book.
    box("File_Base", (-1.235, .773, -3.146), (.382, .021, .198), "wood_mid", .005)
    for z in (-3.237, -3.164, -3.090):
        box("Divider", (-1.235, .849, z), (.376, .138, .012), "wood_dark", .003)
    for i, (x, z, width, height) in enumerate([(-1.24,-3.20,.30,.25),(-1.19,-3.126,.24,.198)]):
        box("Folder", (x, .783 + height/2, z), (width, height, .044), ("velvet","crimson")[i], .004)
        box("Index", (x, .746 + height, z+.023), (.092,.027,.003), "parchment")
        box("Rule", (x, .746 + height, z+.025), (.063,.003,.002), "brass")
    box("Rack_Lip", (-1.235, .81, -3.055), (.38,.06,.012), "wood_light", .003)
    # Ink bottle and nib pen.
    put(add_lathe("Inkpot", (-.96,.7625,-3.079),
                  [(0,0),(.035,0),(.041,.051),(.023,.068),(.023,.078),(0,.078)], mats["velvet"], segs=10))
    put(add_cylinder("Ink_Stopper", (-.96,.848,-3.079), .025,.025,.017,mats["brass"],segs=12))
    put(add_cylinder_between("Pen", (-1.48,.775,-2.553), (-1.31,.775,-2.52), .006,.006,mats["wood_dark"],segs=8))
    put(add_cylinder_between("Pen_Nib", (-1.31,.775,-2.52), (-1.286,.775,-2.515), .006,.001,mats["gilt"],segs=6))


def console(mats, S, tv_pt, angle):
    def put(obj):
        S("Hotspot_TV_Game", obj)

    # The CRT base was 3 cm above the cabinet.
    for z in (-.29,.29):
        put(add_box("CRT_Skid", tv_pt(0,-.264,z), (.34,.032,.054), mats["iron"], bevel=.006, rot_y=angle))
    put(add_box("Console", (-2.984,.282,2.06), (.307,.104,.40), mats["trim"], bevel=.014, bevel_segs=2))
    put(add_box("Slot", (-2.829,.294,2.084), (.005,.016,.236), mats["iron"]))
    for z in (1.90,1.931):
        put(add_cylinder_between("Switch", (-2.835,.28,z), (-2.819,.28,z), .012,.012,mats["crimson"],segs=10))
    for i in range(3):
        put(add_box("Cartridge", (-3.02,.346+.024*i,2.11), (.17,.024,.12),
                    mats[("velvet","terracotta","denim")[i]], bevel=.004))
    # A second, wireless controller with grips, thumbsticks and face buttons.
    angle = -1.32
    def pad(x,y,z):
        return local_pt((-2.998,.56,1.54),angle,(x,y,z))
    put(add_box("Pad", pad(0,.024,0), (.173,.04,.073), mats["graphite"], bevel=.014, bevel_segs=3,rot_y=angle))
    for sign in (-1,1):
        put(add_sphere("Grip",pad(.074*sign,.026,.019),.027,mats["graphite"],
                       scale=(1.25,1,2.12),segs=14,rings=8))
        put(add_cylinder("Stick",pad(.029*sign,.049,.018),.013,.008,.017,mats["iron"],segs=12))
    for w,d in ((.038,.012),(.012,.038)):
        put(add_box("Cross",pad(-.066,.052,-.006),(w,.008,d),mats["trim"],rot_y=angle))
    for i, key in enumerate(("gilt","plant","pink","denim")):
        a=i*math.pi/2
        put(add_cylinder("Button",pad(.067+.016*math.cos(a),.051,-.005+.016*math.sin(a)),
                         .006,.006,.01,mats[key],segs=10))


def observations(mats, S):
    def put(obj):
        S("Decor_Lounge", obj)

    # Two small survey folios. Dark ruling and a compass diagram on the top leaves.
    for x,y,z,angle in [(-1.287,.002,-1.708,-.34),(-1.134,.005,-1.692,.13),
                        (1.822,.002,2.33,.64),(1.823,.005,2.448,.23)]:
        def paper(u,h,v):
            return local_pt((x,y,z),angle,(u,h,v))
        put(add_box("Leaf",paper(0,0,0),(.216,.002,.284),mats["parchment"],rot_y=angle))
        if y < .004:
            continue
        for i,width in enumerate((.107,.135,.082,.142,.111)):
            put(add_box("Notes",paper(width/2-.08,.0016,.028+i*.017),
                        (width,.001,.003),mats["wood_mid"],rot_y=angle))
        for radius in (.028,.047):
            put(add_torus("Compass",paper(0,.002,-.061),radius,.0016,mats["terracotta"],
                          major_segs=20,minor_segs=4))
        put(add_box("Axis",paper(0,.002,-.061),(.135,.001,.003),mats["wood_mid"],rot_y=angle+.48))
    # A wall-mounted midnight blue pennant hanging from a rod with end caps.
    for z in (.403,.867):
        put(add_cylinder_between("Rod_Bracket",(-3.392,2.62,z),(-3.303,2.62,z),.015,.015,mats["brass"],segs=10))
        put(add_sphere("Finial",(-3.32,2.62,z),.024,mats["gilt"],segs=10,rings=6))
    put(add_cylinder_between("Rod",(-3.32,2.62,.395),(-3.32,2.62,.875),.012,.012,mats["wood_dark"],segs=12))
    put(add_box("Banner",(-3.32,2.133,.635),(.012,.97,.386),mats["velvet"],bevel=.003))
    for z in (.462,.808):
        put(add_box("Edging",(-3.313,2.132,z),(.003,.946,.008),mats["gilt"]))
    for y in (1.681,2.57):
        put(add_box("Hem",(-3.313,y,.635),(.003,.009,.377),mats["gilt"]))
    for r in (.102,.134):
        put(add_torus("Rose",(-3.312,2.23,.635),r,.003,mats["gilt"],major_segs=32,minor_segs=4,
                      rot_euler=(0,math.pi/2,0)))
    for i in range(8):
        a=i*math.pi/4
        r=.171 if i%2==0 else .082
        put(add_cylinder_between("Wind",(-3.307,2.23,.635),(-3.307,2.23+r*math.cos(a),.635+r*math.sin(a)),
                                 .024,.001,mats["gilt"],segs=4))
    for i in range(7):
        z=.485+.05*i
        put(add_tube("Tassel",[(-3.32,1.65,z),(-3.318,1.61,z),(-3.311,1.60-.018*(3-abs(i-3)),z)],
                     .004,mats["twine"],bevel_res=0))
