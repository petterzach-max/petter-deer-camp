import json, math
M = json.load(open("private/georef/naip_property.json"))
def ll2px(lat, lon):
    x = lon * 20037508.342789244 / 180; y = math.log(math.tan((90 + lat) * math.pi / 360)) * 6378137
    return (x - M["x0"]) / (M["x1"] - M["x0"]) * M["W"], (M["y1"] - y) / (M["y1"] - M["y0"]) * M["H"]
def px2ll(px, py):
    x = M["x0"] + px / M["W"] * (M["x1"] - M["x0"]); y = M["y1"] - py / M["H"] * (M["y1"] - M["y0"])
    return math.degrees(2 * math.atan(math.exp(y / 6378137)) - math.pi / 2), x / 20037508.342789244 * 180
