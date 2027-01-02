"""Cabinetry for the astronomer's study. Dimensions are in Three.js metres."""
from __future__ import annotations

import math
from .utils import add_box, add_cylinder_between, add_lathe, add_torus


def build_bookcase(mats, S):
    def box(name, center, size, key, bevel=0.0):
        S("Arch_Bookcase", add_box(name, center, size, mats[key], bevel=bevel))

    def inlay(name, a, b, radius, key="brass"):
        S("Arch_Bookcase", add_cylinder_between(name, a, b, radius, radius, mats[key], segs=6))

    # The top surfaces stay aligned with the procedural books and all five plates.
    box("Plinth", (-3.15, .075, -1.05), (.42, .15, 2.58), "wood_dark", .008)
    box("Back", (-3.355, 1.40, -1.05), (.03, 2.56, 2.56), "wood_dark")
    for z, y, h in [(-2.33, 1.41, 2.56), (.23, 1.41, 2.56), (-1.05, 1.82, 1.64)]:
        box("Stile", (-3.14, y, z), (.45, h, .045), "wood_mid", .005)
        box("Flute", (-2.905, y, z), (.026, h, .064), "wood_light", .005)
        box("Fillet", (-2.889, y, z), (.009, h, .021), "wood_dark", .003)
        for end in [-1, 1]:
            level = y + end * (h / 2 - .052)
            box("Capital", (-2.904, level, z), (.068, .104, .095), "wood_mid", .008)
            box("Collar", (-2.904, level - end*.04, z), (.074, .012, .101), "brass", .002)

    for y in [.14, .98, 1.82, 2.64]:
        box("Shelf", (-3.14, y, -1.05), (.45, .04, 2.60), "wood_light", .006)
        box("Ogee", (-2.93, y-.027, -1.05), (.04, .024, 2.60), "wood_mid", .004)
        box("Stringing", (-2.913, y+.006, -1.05), (.005, .004, 2.6), "brass")
    for y, w, d, h, key in [
        (.048, 2.64, .47, .046, "wood_mid"), (2.702, 2.66, .50, .06, "wood_mid"),
        (2.737, 2.70, .52, .012, "brass"), (2.77, 2.75, .56, .055, "wood_light"),
    ]:
        box("Cornice", (-3.12, y, -1.05), (d, h, w), key, .005)

    # Shallow vaulted niches: layered bentwood, gilt ribs and a compass at the zenith.
    for y, z, half in [(1.84, -1.69, .59), (1.84, -.41, .59), (1, -1.69, .59),
                       (1, -.41, .59), (.16, -1.05, 1.22)]:
        box("Felt", (-3.332, y+.39, z), (.014, .778, half*2), "felt")
        for side in (-1, 1):
            edge = z + side * half
            box("Lining", (-3.31, y+.39, edge), (.044, .78, .038), "wood_mid", .004)
            box("Reveal", (-3.30, y+.277, edge-side*.034), (.013, .554, .015), "wood_light")
            box("Impost", (-3.295, y+.554, edge), (.07, .052, .103), "wood_light", .006)
            for k in range(3):
                reach = half*(.25+.20*k)
                end_y = .535+.186*math.sqrt(1-(reach/half)**2)
                inlay("Ray", (-3.319, y+.49, z+side*.07), (-3.319, y+end_y, z+side*reach), .0026)
        for x, rise, radius, key in [(-3.31, .211, .024, "wood_mid"), (-3.289, .193, .006, "brass")]:
            arc = [(x, y+.54+rise*math.sin(k*math.pi/16), z+half*math.cos(k*math.pi/16)) for k in range(17)]
            for a, b in zip(arc, arc[1:]):
                inlay("Archivolt", a, b, radius, key)
        S("Arch_Bookcase", add_torus("Sextant", (-3.313, y+.50, z), .077, .004,
          mats["brass"], major_segs=28, minor_segs=5, rot_euler=(0, math.pi/2, 0)))
        for i in range(8):
            a = i*math.pi/4
            reach = .12 if i%2 == 0 else .056
            S("Arch_Bookcase", add_cylinder_between("Compass", (-3.311, y+.50, z),
              (-3.311, y+.50+reach*math.sin(a), z+reach*math.cos(a)), .017, .001, mats["gilt"], segs=4))
        box("PlateMount", (-2.920, y-.02, z), (.014, .096, .361), "wood_dark", .004)
        for d in (-.186, .186):
            inlay("Rivet", (-2.921,y-.02,z+d), (-2.901,y-.02,z+d), .008)


def build_writing_desk(mats, S):
    def box(name, center, size, key, bevel=0.0):
        S("Hotspot_Desk_About", add_box(name, center, size, mats[key], bevel=bevel))

    # Leave the padded writing surface at the same height as the landing animation.
    box("Desk_Top", (-1.68, .74, -2.86), (2, .045, .88), "wood_light", .011)
    box("Desk_Lip", (-1.68, .710, -2.86), (1.975, .02, .851), "wood_dark", .006)
    box("Desk_Apron", (-1.88, .66, -2.86), (1.4, .088, .78), "wood_mid", .006)
    box("Inlaid_Rail", (-1.88, .64, -2.466), (1.36, .007, .009), "brass")
    box("Desk_Read_Blotter", (-1.26, .766, -2.74), (.72, .006, .48), "leather", .002)
    box("Desk_Key_Mat", (-2, .766, -2.84), (.74, .006, .36), "leather", .002)
    for side in (-1, 1):
        box("Tooling", (-1.26+side*.346, .7694, -2.74), (.002, .001, .455), "gilt")
        box("Tooling", (-1.26, .7694, -2.74+side*.225), (.694, .001, .002), "gilt")
        box("Band", (-1.68, .740, -2.86+side*.44), (1.975, .004, .002), "brass")
    for z in (-3.16, -2.56):
        S("Hotspot_Desk_About", add_lathe("Turned_Leg", (-2.56, 0, z),
          [(.043, 0), (.045, .048), (.027, .07), (.037, .15), (.037, .42), (.05, .48),
           (.042, .52), (.032, .53), (.06, .58), (.06, .705)], mats["wood_mid"], segs=12))
        for y, r in [(.043,.046), (.427,.041), (.525,.043)]:
            S("Hotspot_Desk_About", add_lathe("Leg_Cuff", (-2.56, y, z),
              [(r,0),(r+.003,.005),(r,.016)], mats["brass"], segs=12))
    box("Stretcher", (-2.56, .175, -2.86), (.045, .063, .61), "wood_mid", .005)
    box("Desk_Drawer_Cab", (-.96, .35, -2.86), (.48, .7, .78), "wood_dark", .008)
    box("Cab_Kick", (-.96, .052, -2.86), (.50, .088, .801), "wood_mid", .007)
    for y in (.20,.39,.58):
        box("Drawer", (-.96, y, -2.463), (.436, .181, .028), "wood_light", .006)
        box("Field", (-.96, y, -2.448), (.389, .139, .016), "wood_mid", .005)
        for x in (-1.02, -.90):
            S("Hotspot_Desk_About", add_cylinder_between("Rosette", (x,y,-2.441), (x,y,-2.422),
                .021, .012, mats["brass"], segs=10))
        S("Hotspot_Desk_About", add_cylinder_between("Bar", (-1.03,y,-2.422), (-.89,y,-2.422),
            .007, .007, mats["brass"], segs=10))
    # A closed observing log sits clear of the keyboard and the open book.
    for y, h, key in [(.766,.007,"crimson"), (.777,.015,"parchment"), (.788,.007,"crimson")]:
        box("Journal", (-2.233,y,-2.533), (.288,h,.175), key, .002)
    box("Bookmark", (-2.153,.792,-2.523), (.018,.002,.198), "gilt")
    box("Spine", (-2.377,.777,-2.533), (.009,.030,.173), "crimson", .003)
    for z in (-2.576,-2.483):
        box("Corner", (-2.371,.793,z), (.018,.004,.008), "brass")
