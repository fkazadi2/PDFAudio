-- Réduit la table de getDevelopSettings() à ce dont le moteur a besoin.
-- Les tracés de pinceau et les zones retouchées ne sont pas exportés.
local Reglages = {}

local TEXTES = {
  ProcessVersion = true, WhiteBalance = true, CameraProfile = true,
  ToneCurveName2012 = true,
}

local function listeDeNombres(t)
  if #t == 0 or #t > 256 then return false end
  for i = 1, #t do
    if type(t[i]) ~= 'number' then return false end
  end
  return true
end

function Reglages.filtrer(settings)
  local out = {}
  for key, value in pairs(settings) do
    local kind = type(value)
    if type(key) == 'string' then
      if kind == 'number' or kind == 'boolean' then
        out[key] = value
      elseif kind == 'string' and TEXTES[key] then
        out[key] = value
      elseif kind == 'table' and key:find('^ToneCurve') and listeDeNombres(value) then
        out[key] = value
      end
    end
  end
  return out
end

function Reglages.nombreDeMasques(settings)
  local masks = settings.MaskGroupBasedCorrections
  return type(masks) == 'table' and #masks or 0
end

return Reglages
