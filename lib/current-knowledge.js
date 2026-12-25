function normalized(text){return String(text||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();}
const CREDENTIAL_LABEL="(?:seed[\\s_-]+(?:phrase|words)|mnemonic(?:[\\s_-]+phrase)?|recovery[\\s_-]+phrase|frase[\\s_-]+(?:semilla|de[\\s_-]+recuperacion)|palabras[\\s_-]+semilla|clave[\\s_-]+privada|private[\\s_-]+key|passphrase|passcode|password|contrasena|pin)";
const BENIGN_CREDENTIAL_VALUE="(?:a|an|the|un|una|unos|unas|el|la|los|las|de|del|que|what|used|utilizad[oa]|usad[oa]|needed|necesari[oa]|important|importante|like|como|for|para|not|no|also|tambien|just|solo|only|usually|normalmente|generally|generalmente|something|algo|anything|cualquier|cualquiera|safe|segur[oa]|strong|fuerte|weak|debil|required|requerid[oa]|meant|significa|known|conocid[oa]|stored|guardad[oa]|generated|generad[oa]|different|diferente|secret|secreto|private|privad[oa]|personal|random|aleatori[oa]|case|sensitive|correct|correct[oa]|wrong|incorrect[oa]|valid|valid[oa]|easy|facil|hard|dificil|long|larga?|short|corta?|entropy|entropia|hashed|hash|encrypted|cifrad[oa]|protected|protegid[oa]|useful|util)";
export function isPrivateKnowledgeQuery(text){
 const input=String(text||''),q=normalized(input);
 if(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(input))return true;
 if(/\b(?:0x[a-f0-9]{64}|[a-f0-9]{64})\b/i.test(input))return true;
 if(/\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/.test(input))return true;
 if(/\b(?:sk|pk|ghp|gho|ghs|ghu|github_pat|xox[baprs]|AIza)[-_A-Za-z0-9]{16,}\b/.test(input))return true;
 if(new RegExp(`\\b(?:mi|mis|my|our|nuestro|nuestra|nuestros|nuestras|tu|tus|your)\\s+${CREDENTIAL_LABEL}\\b`,'i').test(q))return true;
 if(new RegExp(`\\b${CREDENTIAL_LABEL}\\s*(?::|=|->|→)\\s*["'\`]?\\S`,'i').test(q))return true;
 if(new RegExp(`\\b${CREDENTIAL_LABEL}\\s+(?:is|es|are|son)\\s+(?!${BENIGN_CREDENTIAL_VALUE}\\b)["'\`]?[\\p{L}\\p{N}]`,'iu').test(q))return true;
 return false;
}
const TEMPORAL_TERMS=/\b(?:ultimo|ultima|ultimos|ultimas|latest|last|reciente|recientes|recent|newest|nuevo|nueva|nuevos|nuevas|new|hoy|today|ayer|yesterday|manana|tomorrow|noticia|noticias|news|actual|actualmente|current|currently|ahora|now|breaking|update|actualizacion|actualizaciones|precio|precios|price|prices|cotizacion|cotizaciones|cotiza|cuanto vale|cuanto cuesta|how much|cost|costo|weather|clima|tiempo|forecast|pronostico|temperatura|temperature|quien gano|who won|winner|ganador|resultado|resultados|result|results|score|marcador|standings|clasificacion|ranking|trending|tendencia|release|released|lanzamiento|estreno|estrenos|version|versiones|disponible|disponibles|available|abierto|cerrado|open|closed|schedule|horario|horarios|eleccion|elecciones|election|elections|poll|encuesta|encuestas|partido|match|game|juego|playoff|playoffs|tournament|torneo|championship|campeonato|stream|streaming|video|videos|youtube|canal|channel|audiencia|tv|show|subida|upload|exchange rate|tipo de cambio|inflacion|inflation|tasa|rate|bitcoin|ethereum|solana|dogecoin|xrp|stock|stocks|accion|acciones|mercado|market|crypto|cripto|criptomoneda|token|tokens|airdrop|tge|listing|mainnet|testnet|devnet|hack|hacked|exploit|scam|estafa|rug|audit|audited|auditado|hackeo|busca|buscar|search|investiga|investigar|research|fuente|fuentes|source|sources|recomienda|recomendar|recommend|dernier|derniere|derniers|dernieres|aujourdhui|hier|demain|actualite|actualites|nouvelles|prix|meteo|resultat|resultats|classement|maintenant|sortie|neueste|neuesten|letzte|letzten|heute|gestern|morgen|nachrichten|aktuell|aktuelle|preis|preise|wetter|ergebnis|ergebnisse|jetzt|verfugbar|neuigkeiten|ontem|amanha|atual|preco|precos|clima|agora|disponivel|versao|lancamento|attuale|notizie|notizia|prezzo|prezzi|meteo|risultato|risultati|adesso|disponibile|versione)\b/i;
const TEMPORAL_NON_LATIN=/最新|ニュース|今日|昨日|明日|速報|価格|天気|結果|現在|動画|최신|뉴스|오늘|어제|내일|가격|날씨|결과|현재|영상|新闻|新聞|今天|昨天|明天|价格|天气|結果|结果|现在|视频|أحدث|أخبار|اليوم|أمس|غداً|غدا|سعر|أسعار|الطقس|نتيجة|نتائج|الآن|حالياً|فيديو|ताज़ा|ताजा|समाचार|आज|कल|कीमत|मौसम|परिणाम|अभी|वीडियो|последние|новости|сегодня|вчера|завтра|цена|погода|результат|сейчас|видео/;
const URL_PATTERN=/https?:\/\/[^\s<>"'`]+/i;
export function knowledgeLookupPlan(text,history=[],now=new Date()){
 const input=String(text||'').trim().slice(0,500),q=normalized(input);
 const self=/\b(tu|tus|puedes|pod(es|rias)|you|your|can you)\b/.test(q)&&/\b(aprender|aprendes|aprendizaje|actualizacion|actualizas|entrenamiento|training|learn|learning|update|knowledge cutoff|memoria|memory)\b/.test(q);
 if(self)return {kind:'capabilities',query:'',needsLookup:false};
 const currentOffice=/\b(presidente|president|primer ministro|prime minister|gobernador|governor|alcalde|mayor|ceo|chief executive|director ejecutivo|chairman|chairwoman|chairperson|chair|head coach|coach|entrenador|seleccionador|owner|dueno|founder|fundador|manager|gerente|lider|leader|director)\b/.test(q);
 const historical=/\b(en|in)\s+(19\d{2}|20[0-2]\d)\b/.test(q)&&!/\b(actual|current|ahora|now|hoy|today)\b/.test(q);
 const temporal=TEMPORAL_TERMS.test(q)||TEMPORAL_NON_LATIN.test(q)||URL_PATTERN.test(input);
 if(!temporal&&(!currentOffice||historical))return {kind:'general',query:'',needsLookup:false};
 // Resolve only a short public-topic follow-up, never upload the conversation.
 let query=input;
 if(currentOffice&&!/estados unidos|united states|ee\.?\s?uu|usa|mexico|argentina|colombia|espana|spain|chile|brasil|brazil|francia|france|salvador|honduras|peru|venezuela|ecuador|guatemala|costa rica|panama/i.test(q)){
  const country=history.filter(m=>m?.role==='user'&&typeof m.content==='string').slice(-4).reverse().map(m=>m.content.match(/Estados Unidos|United States|México|Mexico|Argentina|Colombia|España|Chile|Brasil|Francia|El Salvador|Honduras|Perú|Venezuela|Ecuador|Guatemala|Costa Rica|Panamá/i)?.[0]).find(Boolean);
  if(country)query+=' '+country;
  else if(/\b(presidente|president|primer ministro|prime minister|gobernador|governor|alcalde|mayor)\b/.test(q))return {kind:'clarify-country',query:'',needsLookup:false};
 }
 if(isPrivateKnowledgeQuery(query))return {kind:'private-query',query:'',needsLookup:false};
 return {kind:'current',needsLookup:true,query:(query+(currentOffice&&!historical?' actual '+now.toISOString().slice(0,10):'')).slice(0,500)};
}
export function knowledgeCapabilityReply(locale='es'){
 return locale==='es'
 ? 'Puedo consultar fuentes recientes cuando tu pregunta lo necesita, leer páginas web que me pases y usar esa información en la respuesta, mostrando la fuente y cuándo se consultó. Eso actualiza el contexto de la consulta, no reentrena mi modelo. Si la consulta falla o la fuente no confirma un dato, debo decírtelo.\n\nLa memoria personal es distinta: solo debo afirmar que algo quedó guardado cuando la app lo confirme, y no convertiré tus conversaciones en conocimiento público. La versión de JamdDmaj y la fecha de entrenamiento del proveedor tampoco son lo mismo; no inventaré una fecha de entrenamiento.'
 : 'I can look up recent sources when a question needs them, read pages you share and use that information with its source and retrieval time. This updates the response context, not the underlying model. If lookup fails or a source does not establish a fact, I must say so.\n\nPersonal memory is separate: I should claim a memory was saved only when the app confirms it, and never turn private chats into public knowledge. The JamdDmaj app version is not the provider model training date; I will not invent a training cutoff.';
}
