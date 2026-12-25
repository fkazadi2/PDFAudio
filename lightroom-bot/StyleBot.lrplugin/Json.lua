-- Encodeur JSON minimal (le SDK de Lightroom n'en fournit pas).
local Json = {}

local ESCAPES = {
  ['"'] = '\\"', ['\\'] = '\\\\', ['\b'] = '\\b', ['\f'] = '\\f',
  ['\n'] = '\\n', ['\r'] = '\\r', ['\t'] = '\\t',
}

local function encodeString(s)
  s = s:gsub('[%c"\\]', function(c)
    return ESCAPES[c] or string.format('\\u%04x', c:byte())
  end)
  return '"' .. s .. '"'
end

local function encodeNumber(n)
  if n ~= n or n == math.huge or n == -math.huge then return 'null' end
  -- Selon la langue du système, le séparateur décimal peut être une virgule.
  return (string.format('%.10g', n):gsub(',', '.'))
end

local function encode(value)
  local kind = type(value)
  if kind == 'string' then return encodeString(value) end
  if kind == 'number' then return encodeNumber(value) end
  if kind == 'boolean' then return tostring(value) end
  if kind ~= 'table' then return 'null' end

  local out = {}
  if #value > 0 then
    for i = 1, #value do out[i] = encode(value[i]) end
    return '[' .. table.concat(out, ',') .. ']'
  end
  local keys = {}
  for k in pairs(value) do
    if type(k) == 'string' then keys[#keys + 1] = k end
  end
  table.sort(keys)
  for i, k in ipairs(keys) do
    out[i] = encodeString(k) .. ':' .. encode(value[k])
  end
  return '{' .. table.concat(out, ',') .. '}'
end

Json.encode = encode
return Json
