-- Lecture seule : aucun accès en écriture au catalogue n'est demandé.
local LrApplication = import 'LrApplication'
local LrDialogs = import 'LrDialogs'
local LrFunctionContext = import 'LrFunctionContext'
local LrProgressScope = import 'LrProgressScope'
local LrTasks = import 'LrTasks'

local Json = require 'Json'
local Reglages = require 'Reglages'

local function lirePhoto(photo)
  local settings = photo:getDevelopSettings()
  return {
    id = photo:getRawMetadata('uuid'),
    path = photo:getRawMetadata('path'),
    format = photo:getRawMetadata('fileFormat'),
    captureTime = photo:getRawMetadata('dateTimeOriginal'),
    iso = photo:getRawMetadata('isoSpeedRating'),
    maskCount = Reglages.nombreDeMasques(settings),
    settings = Reglages.filtrer(settings),
  }
end

LrFunctionContext.postAsyncTaskWithContext('StyleBot.extraire', function(context)
  LrDialogs.attachErrorDialogToFunctionContext(context)

  local photos = LrApplication.activeCatalog():getTargetPhotos()
  if #photos == 0 then
    LrDialogs.message('StyleBot', 'Aucune photo à extraire.', 'info')
    return
  end

  -- Sans sélection, Lightroom renvoie tout le film fixe : on fait confirmer.
  local choix = LrDialogs.confirm(
    'Extraire les réglages de ' .. #photos .. ' photo(s) ?',
    'Vos photos et votre catalogue ne seront pas modifiés.',
    'Extraire', 'Annuler')
  if choix ~= 'ok' then return end

  local chemin = LrDialogs.runSavePanel {
    title = "Enregistrer l'extraction",
    prompt = 'Enregistrer',
    requiredFileType = 'json',
    canCreateDirectories = true,
  }
  if not chemin then return end

  local progress = LrProgressScope { title = 'StyleBot : extraction des réglages' }
  progress:attachToFunctionContext(context)
  progress:setCancelable(true)

  local lignes, ignorees, erreurs = {}, 0, 0
  for i, photo in ipairs(photos) do
    if progress:isCanceled() then return end
    -- LrTasks.pcall et non pcall : les lectures du SDK peuvent rendre la main.
    local ok, resultat = LrTasks.pcall(function()
      if photo:getRawMetadata('isVideo') or photo:getRawMetadata('isVirtualCopy') then
        return nil
      end
      return Json.encode(lirePhoto(photo))
    end)
    if not ok then
      erreurs = erreurs + 1
    elseif resultat then
      lignes[#lignes + 1] = resultat
    else
      ignorees = ignorees + 1
    end
    progress:setPortionComplete(i, #photos)
    LrTasks.yield()
  end

  local fichier, raison = io.open(chemin, 'wb')
  if not fichier then error("Impossible d'écrire le fichier : " .. tostring(raison)) end
  local ecrit, raisonEcriture = fichier:write(
    '{"version":1,"photos":[\n', table.concat(lignes, ',\n'), '\n]}\n')
  local ferme = fichier:close()
  if not ecrit or not ferme then
    error('Écriture incomplète : ' .. tostring(raisonEcriture))
  end
  progress:done()

  LrDialogs.message('StyleBot',
    #lignes .. ' photo(s) extraite(s), ' .. ignorees ..
    ' ignorée(s) (vidéos, copies virtuelles), ' .. erreurs .. ' en erreur.', 'info')
end)
