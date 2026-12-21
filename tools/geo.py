import math, json
def ll2px(lat, lon, meta):
    n = 2 ** meta["z"]
    x = (lon + 180) / 360 * n
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    return (x - meta["tx0"]) * 256, (y - meta["ty0"]) * 256
def px2ll(px, py, meta):
    n = 2 ** meta["z"]
    x = px / 256 + meta["tx0"]; y = py / 256 + meta["ty0"]
    lon = x / n * 360 - 180
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / n))))
    return lat, lon
