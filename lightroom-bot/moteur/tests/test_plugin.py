"""Exécute le plugin Lua avec un faux Lightroom. Ne remplace pas un essai réel."""

import json
from pathlib import Path

import pytest

lua51 = pytest.importorskip("lupa.lua51")
PLUGIN = Path(__file__).parents[2] / "StyleBot.lrplugin"

MOCK = r"""
messages, confirmed, savePath, cancelAt = {}, 'ok', nil, nil
local steps = 0
local function photo(meta, settings)
  return {
    getRawMetadata = function(_, k) return meta[k] end,
    getDevelopSettings = function()
      if settings == 'erreur' then error('lecture impossible') end
      return settings
    end,
  }
end
photos = {
  photo({ uuid='A', path='/Photos/été "1".NEF', fileFormat='RAW', dateTimeOriginal=1000.5,
          isoSpeedRating=400 },
        { Exposure2012=0.35, Temperature=5200, WhiteBalance='Custom', ConvertToGrayscale=false,
          ToneCurvePV2012={0,0,255,255}, Caption='Nom du client',
          MaskGroupBasedCorrections={ {a=1}, {a=2} } }),
  photo({ uuid='B', isVideo=true }, {}),
  photo({ uuid='C', isVirtualCopy=true }, {}),
  photo({ uuid='D', path='/d.jpg' }, 'erreur'),
}
local modules = {
  LrApplication = { activeCatalog = function()
    return { getTargetPhotos = function() return photos end } end },
  LrDialogs = {
    attachErrorDialogToFunctionContext = function() end,
    message = function(_, text) messages[#messages+1] = text end,
    confirm = function() return confirmed end,
    runSavePanel = function() return savePath end,
  },
  LrFunctionContext = { postAsyncTaskWithContext = function(_, f) f({}) end },
  LrProgressScope = function() return {
    attachToFunctionContext = function() end, setCancelable = function() end,
    isCanceled = function() steps = steps + 1; return steps == cancelAt end,
    setPortionComplete = function() end, done = function() end } end,
  LrTasks = { pcall = pcall, yield = function() end },
}
function import(name) return assert(modules[name], name) end
"""


@pytest.fixture
def lua():
    runtime = lua51.LuaRuntime()
    runtime.execute(MOCK)
    runtime.globals().package.path = f"{PLUGIN}/?.lua"
    return runtime


def run(lua, path):
    lua.globals().savePath = str(path)
    lua.globals().dofile(str(PLUGIN / "Extraire.lua"))


def test_extraction(lua, tmp_path):
    run(lua, tmp_path / "x.json")
    text = (tmp_path / "x.json").read_text(encoding="utf-8")
    (photo,) = json.loads(text)["photos"]
    assert photo["path"] == '/Photos/été "1".NEF'
    assert photo["captureTime"] == 1000.5
    assert photo["maskCount"] == 2
    assert photo["settings"] == {
        "Exposure2012": 0.35, "Temperature": 5200, "WhiteBalance": "Custom",
        "ConvertToGrayscale": False, "ToneCurvePV2012": [0, 0, 255, 255]}
    assert "client" not in text
    assert "1 photo(s) extraite(s), 2 ignorée(s)" in lua.globals().messages[1]
    assert "1 en erreur" in lua.globals().messages[1]


def test_annulation_n_ecrit_rien(lua, tmp_path):
    lua.globals().cancelAt = 2
    run(lua, tmp_path / "x.json")
    assert not (tmp_path / "x.json").exists()


def test_manifeste_et_lecture_seule(lua):
    info = lua.globals().dofile(str(PLUGIN / "Info.lua"))
    for item in info.LrLibraryMenuItems.values():
        assert (PLUGIN / item.file).is_file()
    code = "".join(f.read_text(encoding="utf-8") for f in PLUGIN.glob("*.lua"))
    for forbidden in ("WriteAccessDo", "applyDevelop", "setRawMetadata", "LrHttp"):
        assert forbidden not in code
