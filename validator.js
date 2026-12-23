/**
 * Validateur Factur-X 2026–2027 (EN 16931 / CII UN/CEFACT D16B + règles FR)
 * 100 % local navigateur & testable sous Node.js sans DOM.
 * Licence MIT — Copyright (c) 2026 Yann Abadie
 */
const _facturXApi = (function () {
  'use strict';

  /* =========================================================================
   * 1. Liens partenaires centralisés (liens affiliés approuvés + URLs officielles)
   * ========================================================================= */

  const PARTNER_LINKS = Object.freeze({
    pennylane:
      'https://lb.affilae.com/r/?p=608019f0b27a1f2e0480a96d&af=885&lp=https%3A%2F%2Fwww.pennylane.com%2Ffr%3Futm_source%3Dafl%26utm_campaign%3Dpennylane-fr%26utm_medium%3Dvalidateur-factur-x-2026-2027',
    indy: 'https://www.indy.fr/?ae=2258',
    tiime:
      'https://lb.affilae.com/r/?p=651c0d1e40e2d575f87b3b27&af=1340&lp=https%3A%2F%2Fwww.tiime.fr%2Ffacturation-electronique-2026%3Futm_source%3Dother%26utm_medium%3Daffiliation%26utm_campaign%3DValidateur%2520Factur-X%25202026-2027%26ae%3D1340%26program_id%3D651c0d1e40e2d575f87b3b27%26program_name%3DTiime',
    qonto:
      'https://lb.affilae.com/r/?p=5ce4f2a2b6302009e29d84f3&af=3593&lp=https%3A%2F%2Fqonto.com%2Ffr%3Futm_medium%3Daffilaefr%26utm_source%3Daffiliate%26utm_campaign%3Dvalidateur-factur-x-2026-2027',
    shine:
      'https://www.shine.fr/lp/outil-facturation-gratuit/?utm_source=affilae&utm_medium=affiliation&utm_campaign=validateur-factur-x-2026-2027&utm_content=2481&ae=2481',
    abby:
      'https://lb.affilae.com/r/?p=620239042458145515dfbb22&af=1170&lp=https%3A%2F%2Fabby.fr%2F%3Futm_campaign%3Daffiliation%26utm_medium%3Dpartner%26utm_source%3DValidateur%2520Factur-X%25202026-2027',
    legalplace:
      'https://www.legalplace.fr/?utm_source=affilae&utm_medium=partner&utm_campaign=Validateur%20Factur-X%202026-2027&ae=1900',
  });

  /**
   * Détecte si une URL contient un marqueur de suivi ou d'affiliation
   * (utm_, affilae, ae=).
   */
  function isTrackedUrl(url) {
    if (typeof url !== 'string' || !url.trim()) return false;
    return /(?:[?&#]utm_|[?&#]ae=|affilae)/i.test(url);
  }

  /**
   * Retourne l'attribut rel adapté :
   * - "noopener noreferrer sponsored" dès qu'une URL trackée est renseignée
   * - "noopener noreferrer" pour une URL officielle propre
   */
  function getPartnerRel(url) {
    return isTrackedUrl(url) ? 'noopener noreferrer sponsored' : 'noopener noreferrer';
  }

  /**
   * Résout un partenaire depuis PARTNER_LINKS (ou une table surchargée en test).
   */
  function resolvePartnerLink(partnerKey, linksMap) {
    const map = linksMap || PARTNER_LINKS;
    if (!partnerKey || !Object.prototype.hasOwnProperty.call(map, partnerKey)) {
      return null;
    }
    const url = map[partnerKey];
    const tracked = isTrackedUrl(url);
    return {
      key: partnerKey,
      url,
      tracked,
      rel: getPartnerRel(url),
    };
  }

  /**
   * Injecte href, rel et target sur tous les liens [data-partner] du DOM.
   */
  function applyPartnerLinks(doc, linksMap) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return 0;
    const map = linksMap || PARTNER_LINKS;
    const anchors = doc.querySelectorAll('a[data-partner]');
    let count = 0;
    for (const anchor of anchors) {
      const key = anchor.getAttribute('data-partner');
      const resolved = resolvePartnerLink(key, map);
      if (!resolved) continue;
      anchor.setAttribute('href', resolved.url);
      anchor.setAttribute('rel', resolved.rel);
      anchor.setAttribute('target', '_blank');
      count += 1;
    }
    return count;
  }

  /* =========================================================================
   * 2. Parseur XML autonome (sans DOMParser, protection anti-XXE stricte)
   * ========================================================================= */

  const MAX_XML_BYTES = 10 * 1024 * 1024;
  const MAX_PDF_BYTES = 25 * 1024 * 1024;

  function hasXxeConstruct(xmlText) {
    return /<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xmlText);
  }

  function decodeXmlEntities(str) {
    if (!str || str.indexOf('&') === -1) return str;
    return str.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, function (match, ent) {
      switch (ent) {
        case 'amp':
          return '&';
        case 'lt':
          return '<';
        case 'gt':
          return '>';
        case 'quot':
          return '"';
        case 'apos':
          return "'";
        default: {
          const code = ent.startsWith('#x')
            ? parseInt(ent.slice(2), 16)
            : parseInt(ent.slice(1), 10);
          if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return match;
          try {
            return String.fromCodePoint(code);
          } catch (_) {
            return match;
          }
        }
      }
    });
  }

  function localNameOf(tagName) {
    const idx = tagName.indexOf(':');
    return idx === -1 ? tagName : tagName.slice(idx + 1);
  }

  function parseAttributes(attrText) {
    const attrs = Object.create(null);
    if (!attrText || !attrText.trim()) return attrs;
    const attrRegex = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let m;
    while ((m = attrRegex.exec(attrText)) !== null) {
      const fullName = m[1];
      const val = decodeXmlEntities(m[2] !== undefined ? m[2] : m[3]);
      attrs[fullName] = val;
      const loc = localNameOf(fullName);
      if (!(loc in attrs)) {
        attrs[loc] = val;
      }
    }
    return attrs;
  }

  /**
   * Parse un document XML bien formé en arbre léger indépendant du DOM.
   * Rejette immédiatement <!DOCTYPE et <!ENTITY (anti-XXE).
   */
  function parseXml(xmlInput) {
    if (typeof xmlInput !== 'string') {
      return { ok: false, code: 'XML-INPUT', message: 'Contenu XML manquant ou illisible.' };
    }
    if (xmlInput.length > MAX_XML_BYTES) {
      return {
        ok: false,
        code: 'XML-SIZE',
        message: 'Le fichier XML dépasse la taille maximale autorisée (10 Mo).',
      };
    }

    const cleaned = xmlInput.replace(/^\uFEFF/, '');
    if (!cleaned.trim()) {
      return { ok: false, code: 'XML-EMPTY', message: 'Le fichier XML est vide.' };
    }

    if (hasXxeConstruct(cleaned)) {
      return {
        ok: false,
        code: 'SEC-XXE',
        message:
          'Déclaration <!DOCTYPE ou <!ENTITY détectée et bloquée (protection anti-XXE).',
      };
    }

    const stack = [];
    let rootNode = null;
    let pos = 0;
    const len = cleaned.length;

    while (pos < len) {
      const lt = cleaned.indexOf('<', pos);
      if (lt === -1) {
        const tail = cleaned.slice(pos);
        if (stack.length > 0) {
          stack[stack.length - 1].text += decodeXmlEntities(tail);
        } else if (tail.trim()) {
          return {
            ok: false,
            code: 'XML-SYNTAX',
            message: 'Texte inattendu hors élément racine XML.',
          };
        }
        break;
      }

      if (lt > pos) {
        const textChunk = cleaned.slice(pos, lt);
        if (stack.length > 0) {
          stack[stack.length - 1].text += decodeXmlEntities(textChunk);
        } else if (textChunk.trim()) {
          return {
            ok: false,
            code: 'XML-SYNTAX',
            message: 'Contenu textuel inattendu avant la racine XML.',
          };
        }
      }

      // Commentaire <!-- ... -->
      if (cleaned.startsWith('<!--', lt)) {
        const endComment = cleaned.indexOf('-->', lt + 4);
        if (endComment === -1) {
          return { ok: false, code: 'XML-SYNTAX', message: 'Commentaire XML non fermé.' };
        }
        pos = endComment + 3;
        continue;
      }

      // CDATA <![CDATA[ ... ]]>
      if (cleaned.startsWith('<![CDATA[', lt)) {
        const endCdata = cleaned.indexOf(']]>', lt + 9);
        if (endCdata === -1) {
          return { ok: false, code: 'XML-SYNTAX', message: 'Section CDATA non fermée.' };
        }
        if (stack.length > 0) {
          stack[stack.length - 1].text += cleaned.slice(lt + 9, endCdata);
        }
        pos = endCdata + 3;
        continue;
      }

      // Processing instruction <? ... ?>
      if (cleaned.startsWith('<?', lt)) {
        const endPi = cleaned.indexOf('?>', lt + 2);
        if (endPi === -1) {
          return {
            ok: false,
            code: 'XML-SYNTAX',
            message: 'Instruction de traitement XML (<?...?>) non fermée.',
          };
        }
        pos = endPi + 2;
        continue;
      }

      // Autre déclaration <! ... >
      if (cleaned.startsWith('<!', lt)) {
        return {
          ok: false,
          code: 'SEC-XXE',
          message: 'Déclaration XML <!...> non autorisée.',
        };
      }

      // Recherche de la fin de balise '>' en respectant les guillemets
      let gt = -1;
      let quote = null;
      for (let i = lt + 1; i < len; i++) {
        const ch = cleaned[i];
        if (quote) {
          if (ch === quote) quote = null;
        } else if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === '>') {
          gt = i;
          break;
        }
      }
      if (gt === -1) {
        return { ok: false, code: 'XML-SYNTAX', message: 'Balise XML non fermée.' };
      }

      const rawTag = cleaned.slice(lt + 1, gt).trim();
      pos = gt + 1;

      if (!rawTag) {
        return { ok: false, code: 'XML-SYNTAX', message: 'Balise XML vide (<>).' };
      }

      // Balise fermante </Tag>
      if (rawTag.startsWith('/')) {
        const closeName = rawTag.slice(1).trim();
        if (stack.length === 0) {
          return {
            ok: false,
            code: 'XML-SYNTAX',
            message: 'Balise fermante inattendue </' + closeName + '>.',
          };
        }
        const top = stack.pop();
        if (top.tag !== closeName) {
          return {
            ok: false,
            code: 'XML-SYNTAX',
            message:
              'Balises mal imbriquées : <' + top.tag + '> fermée par </' + closeName + '>.',
          };
        }
        continue;
      }

      const selfClosing = rawTag.endsWith('/');
      const tagContent = selfClosing ? rawTag.slice(0, -1).trim() : rawTag;
      const spaceIdx = tagContent.search(/\s/);
      const tagName = spaceIdx === -1 ? tagContent : tagContent.slice(0, spaceIdx);
      const attrPart = spaceIdx === -1 ? '' : tagContent.slice(spaceIdx + 1);

      if (!/^[A-Za-z_][\w:.-]*$/.test(tagName)) {
        return {
          ok: false,
          code: 'XML-SYNTAX',
          message: 'Nom de balise XML invalide : ' + tagName,
        };
      }

      const node = {
        tag: tagName,
        localName: localNameOf(tagName),
        attrs: parseAttributes(attrPart),
        children: [],
        text: '',
      };

      if (stack.length > 0) {
        stack[stack.length - 1].children.push(node);
      } else {
        if (rootNode !== null) {
          return {
            ok: false,
            code: 'XML-SYNTAX',
            message: 'Le document XML contient plusieurs éléments racines.',
          };
        }
        rootNode = node;
      }

      if (!selfClosing) {
        stack.push(node);
      }
    }

    if (stack.length > 0) {
      return {
        ok: false,
        code: 'XML-SYNTAX',
        message: 'Balise XML non refermée : <' + stack[stack.length - 1].tag + '>.',
      };
    }

    if (!rootNode) {
      return { ok: false, code: 'XML-SYNTAX', message: 'Aucun élément racine XML trouvé.' };
    }

    return { ok: true, root: rootNode };
  }

  function findAll(node, ...path) {
    if (!node || path.length === 0) return [];
    let current = [node];
    for (const seg of path) {
      const next = [];
      for (const n of current) {
        for (const child of n.children) {
          if (child.localName === seg) {
            next.push(child);
          }
        }
      }
      current = next;
      if (current.length === 0) break;
    }
    return current;
  }

  function findFirst(node, ...path) {
    const list = findAll(node, ...path);
    return list.length > 0 ? list[0] : null;
  }

  function getText(node, ...path) {
    const target = path.length === 0 ? node : findFirst(node, ...path);
    return target ? target.text.trim() : '';
  }

  /* =========================================================================
   * 3. Extraction locale du XML Factur-X embarqué dans un fichier PDF/A-3
   * ========================================================================= */

  function bytesToLatin1(uint8) {
    const chunkSize = 0x8000;
    const parts = [];
    for (let i = 0; i < uint8.length; i += chunkSize) {
      parts.push(String.fromCharCode.apply(null, uint8.subarray(i, i + chunkSize)));
    }
    return parts.join('');
  }

  async function decompressWithFormat(bytes, format) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('DecompressionStream indisponible dans cet environnement.');
    }
    const ds = new DecompressionStream(format);
    const writer = ds.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const reader = ds.readable.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
      if (total > MAX_XML_BYTES) {
        throw new Error('Flux XML décompressé trop volumineux (> 10 Mo).');
      }
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return merged;
  }

  async function inflatePdfStream(rawBytes) {
    try {
      return await decompressWithFormat(rawBytes, 'deflate');
    } catch (_) {
      return await decompressWithFormat(rawBytes, 'deflate-raw');
    }
  }

  function decodeUtf8(bytes) {
    if (typeof TextDecoder !== 'undefined') {
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    }
    return Buffer.from(bytes).toString('utf8');
  }

  function looksLikeFacturXXml(text) {
    if (!text) return false;
    const trimmed = text.replace(/^\uFEFF/, '').trimStart();
    if (!trimmed.startsWith('<')) return false;
    return (
      /CrossIndustryInvoice/i.test(trimmed) ||
      /<!\s*(?:DOCTYPE|ENTITY)\b/i.test(trimmed)
    );
  }

  function extractStreamPayload(uint8, binStr, objHeaderStr, streamKeywordIndex) {
    let start = streamKeywordIndex + 6; // longueur de "stream"
    if (uint8[start] === 0x0d && uint8[start + 1] === 0x0a) {
      start += 2;
    } else if (uint8[start] === 0x0a || uint8[start] === 0x0d) {
      start += 1;
    }

    let end = -1;
    const directLenMatch = objHeaderStr.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/);
    if (directLenMatch) {
      const declaredLen = parseInt(directLenMatch[1], 10);
      if (Number.isFinite(declaredLen) && declaredLen >= 0 && start + declaredLen <= uint8.length) {
        const after = binStr.slice(start + declaredLen, start + declaredLen + 20);
        if (/^\s*endstream\b/.test(after)) {
          end = start + declaredLen;
        }
      }
    }

    if (end === -1) {
      const endstreamIdx = binStr.indexOf('endstream', start);
      if (endstreamIdx === -1) return null;
      end = endstreamIdx;
      while (end > start && (uint8[end - 1] === 0x0a || uint8[end - 1] === 0x0d)) {
        end -= 1;
      }
    }

    const rawBytes = uint8.subarray(start, end);
    const isFlate = /\/Filter\s*(?:\[\s*)?\/FlateDecode\b/.test(objHeaderStr);
    const hasUnsupportedFilter =
      /\/Filter\s*/.test(objHeaderStr) && !isFlate;

    return { rawBytes, isFlate, hasUnsupportedFilter };
  }

  async function tryDecodeCandidateStream(uint8, binStr, objHeader, streamIdx, filenameHint) {
    const payload = extractStreamPayload(uint8, binStr, objHeader, streamIdx);
    if (!payload || payload.rawBytes.length === 0) return null;
    if (payload.hasUnsupportedFilter) return null;

    let decodedBytes = payload.rawBytes;
    if (payload.isFlate) {
      try {
        decodedBytes = await inflatePdfStream(payload.rawBytes);
      } catch (_) {
        return null;
      }
    }

    const text = decodeUtf8(decodedBytes).replace(/^\uFEFF/, '');
    if (looksLikeFacturXXml(text)) {
      return {
        ok: true,
        xml: text,
        filename: filenameHint || 'factur-x.xml',
        compressed: payload.isFlate,
      };
    }
    return null;
  }

  /**
   * Extrait localement le flux XML embarqué (factur-x.xml / zugferd-invoice.xml)
   * depuis un PDF/A-3, y compris compressé /FlateDecode.
   */
  async function extractFacturXXmlFromPdf(bufferInput) {
    const uint8 =
      bufferInput instanceof Uint8Array
        ? bufferInput
        : new Uint8Array(bufferInput);

    if (uint8.byteLength === 0) {
      return {
        ok: false,
        code: 'PDF-EMPTY',
        message: 'Le fichier PDF est vide.',
      };
    }
    if (uint8.byteLength > MAX_PDF_BYTES) {
      return {
        ok: false,
        code: 'PDF-SIZE',
        message: 'Le fichier PDF dépasse la taille maximale autorisée (25 Mo).',
      };
    }

    const headerProbe = bytesToLatin1(uint8.subarray(0, Math.min(1024, uint8.length)));
    if (headerProbe.indexOf('%PDF-') === -1) {
      return {
        ok: false,
        code: 'PDF-INVALID',
        message: 'En-tête PDF (%PDF-) introuvable : ce fichier ne semble pas être un PDF valide.',
      };
    }

    const binStr = bytesToLatin1(uint8);

    // Passe 1 : recherche ciblée via FileSpec (/F ou /UF pointant vers factur-x.xml / zugferd / .xml)
    const fileSpecRegex =
      /\/(?:UF|F)\s*\(([^)]*(?:factur-x|zugferd|xrechnung|\.xml)[^)]*)\)/gi;
    let fsMatch;
    while ((fsMatch = fileSpecRegex.exec(binStr)) !== null) {
      const filename = fsMatch[1];
      const windowStart = Math.max(0, fsMatch.index - 400);
      const windowEnd = Math.min(binStr.length, fsMatch.index + 800);
      const neighborhood = binStr.slice(windowStart, windowEnd);
      const efMatch = neighborhood.match(/\/EF\s*<<[^>]*?\/(?:UF|F)\s+(\d+)\s+(\d+)\s+R/s);
      if (efMatch) {
        const objNum = efMatch[1];
        const genNum = efMatch[2];
        const objRegex = new RegExp(`(?:^|[\\r\\n])${objNum}\\s+${genNum}\\s+obj\\b`, 'g');
        let objMatch;
        while ((objMatch = objRegex.exec(binStr)) !== null) {
          const objStart = objMatch.index;
          const streamIdx = binStr.indexOf('stream', objStart);
          const endObjIdx = binStr.indexOf('endobj', objStart);
          if (streamIdx !== -1 && (endObjIdx === -1 || streamIdx < endObjIdx)) {
            const objHeader = binStr.slice(objStart, streamIdx);
            const found = await tryDecodeCandidateStream(
              uint8,
              binStr,
              objHeader,
              streamIdx,
              filename
            );
            if (found) return found;
          }
        }
      }
    }

    // Passe 2 : balayage des flux EmbeddedFile ou XML dans le PDF
    const objStreamRegex = /\b\d+\s+\d+\s+obj\b([\s\S]*?)stream(?=\r\n|\n|\r)/g;
    let match;
    while ((match = objStreamRegex.exec(binStr)) !== null) {
      const objHeader = match[1];
      if (objHeader.length > 4096) continue;
      const isCandidate =
        /\/Type\s*\/EmbeddedFile\b/.test(objHeader) ||
        /\/Subtype\s*\/(?:text#2Fxml|application#2Fxml|xml)\b/i.test(objHeader) ||
        /\/Params\s*<</.test(objHeader);
      if (!isCandidate) continue;
      const streamIdx = match.index + match[0].length - 6;
      const found = await tryDecodeCandidateStream(uint8, binStr, objHeader, streamIdx, null);
      if (found) return found;
    }

    // Passe 3 : flux XML non typé mais contenant CrossIndustryInvoice
    objStreamRegex.lastIndex = 0;
    while ((match = objStreamRegex.exec(binStr)) !== null) {
      const objHeader = match[1];
      if (objHeader.length > 4096) continue;
      if (/\/Subtype\s*\/(?:Image|Form|Type1C|CIDFontType0C|OpenType)\b/.test(objHeader)) {
        continue;
      }
      const streamIdx = match.index + match[0].length - 6;
      const found = await tryDecodeCandidateStream(uint8, binStr, objHeader, streamIdx, null);
      if (found) return found;
    }

    return {
      ok: false,
      code: 'PDF-NO-FACTURX',
      message:
        'Ce PDF ne contient aucun fichier XML Factur-X embarqué (factur-x.xml ou zugferd-invoice.xml). Un PDF simple sans données structurées XML ne satisfait pas les exigences de la facturation électronique 2026–2027.',
    };
  }

  /* =========================================================================
   * 4. Validateurs métier France & EN 16931 (SIREN, TVA FR, profil, dates)
   * ========================================================================= */

  /**
   * Valide un SIREN français (9 chiffres + algorithme de Luhn standard).
   */
  function validateSiren(rawValue) {
    const cleaned = String(rawValue || '').replace(/[\s.-]+/g, '');
    if (!cleaned) {
      return { valid: false, normalized: '', reason: 'SIREN absent.' };
    }
    if (!/^\d{9}$/.test(cleaned)) {
      return {
        valid: false,
        normalized: cleaned,
        reason:
          cleaned.length === 14 && /^\d{14}$/.test(cleaned)
            ? 'Un SIRET (14 chiffres) a été fourni ; le champ BT-30/BT-47 attend un SIREN à 9 chiffres.'
            : 'Le SIREN doit comporter exactement 9 chiffres.',
      };
    }
    if (cleaned === '000000000') {
      return { valid: false, normalized: cleaned, reason: 'SIREN nul (000000000) invalide.' };
    }

    let sum = 0;
    for (let i = 0; i < 9; i++) {
      let digit = cleaned.charCodeAt(i) - 48;
      // En partant de la droite, on double les positions paires (indices 1, 3, 5, 7 depuis la gauche)
      if (i % 2 === 1) {
        digit *= 2;
        if (digit > 9) digit -= 9;
      }
      sum += digit;
    }

    if (sum % 10 !== 0) {
      return {
        valid: false,
        normalized: cleaned,
        reason: 'Clé de contrôle Luhn invalide pour le SIREN ' + cleaned + '.',
      };
    }

    return { valid: true, normalized: cleaned, reason: 'SIREN conforme (Luhn valide).' };
  }

  /**
   * Valide un numéro de TVA intracommunautaire français (FR + clé DGFiP + SIREN 9 chiffres).
   */
  function validateFrenchVat(rawValue, expectedSiren) {
    const cleaned = String(rawValue || '').replace(/[\s.-]+/g, '').toUpperCase();
    if (!cleaned) {
      return { valid: false, normalized: '', reason: 'Numéro de TVA intracommunautaire absent.' };
    }
    if (!cleaned.startsWith('FR')) {
      // TVA UE hors France : contrôle syntaxique général
      if (/^[A-Z]{2}[A-Z0-9]{2,13}$/.test(cleaned)) {
        return {
          valid: true,
          normalized: cleaned,
          country: cleaned.slice(0, 2),
          reason: 'Numéro de TVA intracommunautaire hors France (format syntaxique reconnu).',
        };
      }
      return {
        valid: false,
        normalized: cleaned,
        reason: 'Format de numéro de TVA intracommunautaire invalide : ' + cleaned + '.',
      };
    }

    const match = cleaned.match(/^FR([0-9A-HJ-NP-Z]{2})(\d{9})$/);
    if (!match) {
      return {
        valid: false,
        normalized: cleaned,
        reason:
          'Format de TVA française invalide (attendu : FR + 2 caractères hors I/O + SIREN 9 chiffres).',
      };
    }

    const key = match[1];
    const sirenPart = match[2];
    const sirenCheck = validateSiren(sirenPart);
    if (!sirenCheck.valid) {
      return {
        valid: false,
        normalized: cleaned,
        siren: sirenPart,
        reason: 'Le SIREN intégré dans le numéro de TVA (' + sirenPart + ') est invalide.',
      };
    }

    if (/^\d{2}$/.test(key)) {
      const expectedKey = String((12 + 3 * (Number(sirenPart) % 97)) % 97).padStart(2, '0');
      if (key !== expectedKey) {
        return {
          valid: false,
          normalized: cleaned,
          siren: sirenPart,
          expectedKey,
          reason:
            'Clé de TVA française invalide : clé « ' +
            key +
            ' » fournie, clé attendue « ' +
            expectedKey +
            ' » pour le SIREN ' +
            sirenPart +
            '.',
        };
      }
    }

    if (expectedSiren) {
      const cleanExpected = String(expectedSiren).replace(/[\s.-]+/g, '');
      if (/^\d{9}$/.test(cleanExpected) && cleanExpected !== sirenPart) {
        return {
          valid: false,
          normalized: cleaned,
          siren: sirenPart,
          reason:
            'Incohérence entre le SIREN du numéro de TVA (' +
            sirenPart +
            ') et le SIREN vendeur BT-30 (' +
            cleanExpected +
            ').',
        };
      }
    }

    return {
      valid: true,
      normalized: cleaned,
      country: 'FR',
      siren: sirenPart,
      reason: 'Numéro de TVA française conforme (clé DGFiP et SIREN cohérents).',
    };
  }

  /**
   * Détecte le profil Factur-X / EN 16931 à partir de l'URN BT-24.
   */
  function detectProfile(urnRaw) {
    const urn = String(urnRaw || '').trim();
    if (!urn) {
      return { code: 'UNKNOWN', label: 'Inconnu (BT-24 absent)', urn: '', recognized: false };
    }
    const lower = urn.toLowerCase();

    if (lower.includes(':minimum') || lower.endsWith(':minimum')) {
      return { code: 'MINIMUM', label: 'MINIMUM', urn, recognized: true };
    }
    if (lower.includes(':basicwl') || lower.includes(':basic-wl')) {
      return { code: 'BASIC WL', label: 'BASIC WL', urn, recognized: true };
    }
    if (lower.includes(':extended')) {
      return { code: 'EXTENDED', label: 'EXTENDED', urn, recognized: true };
    }
    if (lower.includes(':basic')) {
      return { code: 'BASIC', label: 'BASIC', urn, recognized: true };
    }
    if (
      lower === 'urn:cen.eu:en16931:2017' ||
      lower.includes('urn:cen.eu:en16931:2017') ||
      lower.includes(':en16931') ||
      lower.includes(':comfort')
    ) {
      return { code: 'EN 16931', label: 'EN 16931', urn, recognized: true };
    }

    return { code: 'UNKNOWN', label: 'Profil non reconnu', urn, recognized: false };
  }

  function validateDate102(rawDate, formatAttr) {
    if (!rawDate) {
      return { valid: false, formatted: '', reason: 'Date d’émission BT-2 absente.' };
    }
    if (formatAttr && formatAttr !== '102') {
      return {
        valid: false,
        formatted: rawDate,
        reason: 'Attribut format="' + formatAttr + '" non conforme (format="102" YYYYMMDD requis).',
      };
    }
    if (!/^\d{8}$/.test(rawDate)) {
      return {
        valid: false,
        formatted: rawDate,
        reason: 'La date BT-2 doit suivre le format AAAAMMJJ (format 102).',
      };
    }
    const year = parseInt(rawDate.slice(0, 4), 10);
    const month = parseInt(rawDate.slice(4, 6), 10);
    const day = parseInt(rawDate.slice(6, 8), 10);
    const d = new Date(Date.UTC(year, month - 1, day));
    if (
      d.getUTCFullYear() !== year ||
      d.getUTCMonth() + 1 !== month ||
      d.getUTCDate() !== day
    ) {
      return {
        valid: false,
        formatted: rawDate,
        reason: 'Date calendaire invalide : ' + rawDate + '.',
      };
    }
    const formatted =
      String(day).padStart(2, '0') +
      '/' +
      String(month).padStart(2, '0') +
      '/' +
      String(year);
    return { valid: true, formatted, reason: 'Date au format 102 valide (' + formatted + ').' };
  }

  function parseAmount(raw) {
    if (raw === null || raw === undefined) return null;
    const str = String(raw).trim();
    if (!str) return null;
    if (!/^[+-]?\d+(?:\.\d+)?$/.test(str)) return null;
    const num = Number(str);
    return Number.isFinite(num) ? num : null;
  }

  function round2(n) {
    return Math.round((n + Number.EPSILON) * 100) / 100;
  }

  function nearlyEqual(a, b, tolerance = 0.01) {
    return Math.abs(a - b) <= tolerance + 1e-9;
  }

  function formatCurrency(value, currency) {
    if (value === null || value === undefined || !Number.isFinite(value)) return '—';
    const cur = currency && /^[A-Z]{3}$/.test(currency) ? currency : 'EUR';
    try {
      return new Intl.NumberFormat('fr-FR', {
        style: 'currency',
        currency: cur,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(value);
    } catch (_) {
      return value.toFixed(2) + ' ' + cur;
    }
  }

  const TYPE_CODE_LABELS = Object.freeze({
    '380': 'Facture commerciale',
    '381': 'Avoir (note de crédit)',
    '386': "Facture d'acompte",
    '384': 'Facture rectificative',
    '389': 'Auto-facturation',
  });

  const PRIMARY_TYPE_CODES = new Set(['380', '381', '386']);
  const EXTENDED_EN16931_TYPE_CODES = new Set([
    '261',
    '380',
    '381',
    '384',
    '386',
    '389',
    '393',
    '394',
    '395',
    '456',
    '457',
    '458',
    '500',
    '501',
    '502',
    '503',
    '751',
  ]);

  /* =========================================================================
   * 5. Moteur principal de contrôle Factur-X (déterministe, sans DOM)
   * ========================================================================= */

  function validateFacturX(xmlInput) {
    const checks = [];

    function addCheck(id, category, severity, title, message, reference) {
      checks.push({ id, category, severity, title, message, reference: reference || '' });
    }

    function finalize(profile, summary) {
      const errors = checks.filter((c) => c.severity === 'error');
      const warnings = checks.filter((c) => c.severity === 'warning');
      const passed = checks.filter((c) => c.severity === 'pass');
      return {
        status: errors.length === 0 ? 'PASS' : 'FAIL',
        profile,
        summary,
        counts: {
          passed: passed.length,
          errors: errors.length,
          warnings: warnings.length,
          total: checks.length,
        },
        checks,
        errors,
        warnings,
        passed,
      };
    }

    const emptySummary = {
      invoiceNumber: '',
      issueDate: '',
      issueDateRaw: '',
      typeCode: '',
      typeLabel: '',
      currency: '',
      sellerName: '',
      sellerSiren: '',
      sellerVat: '',
      sellerCountry: '',
      buyerName: '',
      buyerSiren: '',
      buyerCountry: '',
      lineCount: 0,
      lineTotal: null,
      allowanceTotal: 0,
      chargeTotal: 0,
      taxBasisTotal: null,
      taxTotal: null,
      grandTotal: null,
      prepaidTotal: 0,
      roundingAmount: 0,
      duePayable: null,
      isFranchise293B: false,
    };

    const unknownProfile = { code: 'UNKNOWN', label: 'Inconnu', urn: '', recognized: false };

    // 1. Sécurité anti-XXE & syntaxe XML
    const parsed = parseXml(xmlInput);
    if (!parsed.ok) {
      addCheck(
        parsed.code,
        'securite',
        'error',
        parsed.code === 'SEC-XXE'
          ? 'Sécurité XML (protection anti-XXE)'
          : 'Structure XML',
        parsed.message,
        parsed.code === 'SEC-XXE' ? 'OWASP XXE' : 'XML 1.0'
      );
      return finalize(unknownProfile, emptySummary);
    }

    addCheck(
      'SEC-XXE',
      'securite',
      'pass',
      'Sécurité XML (anti-XXE)',
      'Aucune déclaration <!DOCTYPE ni <!ENTITY détectée.',
      'OWASP XXE'
    );

    const root = parsed.root;
    if (root.localName !== 'CrossIndustryInvoice') {
      const ublHint =
        root.localName === 'Invoice' || root.localName === 'CreditNote'
          ? ' Ce document semble au format UBL ; Factur-X utilise la syntaxe CII (CrossIndustryInvoice).'
          : '';
      addCheck(
        'XML-ROOT',
        'profil',
        'error',
        'Élément racine Factur-X CII',
        'Élément racine <' +
          root.tag +
          '> inattendu : <rsm:CrossIndustryInvoice> (UN/CEFACT D16B) est requis.' +
          ublHint,
        'Factur-X 1.09.2'
      );
      return finalize(unknownProfile, emptySummary);
    }

    // 2. Détection du profil Factur-X (BT-24)
    const guidelineUrn = getText(
      root,
      'ExchangedDocumentContext',
      'GuidelineSpecifiedDocumentContextParameter',
      'ID'
    );
    const businessProcessId = getText(
      root,
      'ExchangedDocumentContext',
      'BusinessProcessSpecifiedDocumentContextParameter',
      'ID'
    );
    const profile = detectProfile(guidelineUrn);

    if (!profile.recognized) {
      addCheck(
        'BT-24',
        'profil',
        'error',
        'Profil Factur-X (BT-24)',
        guidelineUrn
          ? 'URN de profil non reconnu : « ' + guidelineUrn + ' ».'
          : 'Identifiant de profil BT-24 absent (GuidelineSpecifiedDocumentContextParameter/ID).',
        'EN 16931 / Factur-X 1.09.2'
      );
    } else if (profile.code === 'MINIMUM' || profile.code === 'BASIC WL') {
      addCheck(
        'BT-24',
        'profil',
        'warning',
        'Profil Factur-X (BT-24)',
        'Profil ' +
          profile.label +
          ' détecté. Attention : en France 2026–2027, les factures B2B structurées complètes requièrent généralement le profil EN 16931 ou EXTENDED.',
        'Factur-X 1.09.2'
      );
    } else {
      addCheck(
        'BT-24',
        'profil',
        'pass',
        'Profil Factur-X (BT-24)',
        'Profil ' + profile.label + ' détecté (' + profile.urn + ').',
        'Factur-X 1.09.2'
      );
    }

    // 3. Extraction des nœuds principaux
    const exchangedDoc = findFirst(root, 'ExchangedDocument');
    const transaction = findFirst(root, 'SupplyChainTradeTransaction');
    const agreement = findFirst(transaction, 'ApplicableHeaderTradeAgreement');
    const settlement = findFirst(transaction, 'ApplicableHeaderTradeSettlement');
    const seller = findFirst(agreement, 'SellerTradeParty');
    const buyer = findFirst(agreement, 'BuyerTradeParty');
    const summation = findFirst(settlement, 'SpecifiedTradeSettlementHeaderMonetarySummation');
    const lines = findAll(transaction, 'IncludedSupplyChainTradeLineItem');
    const headerTaxes = findAll(settlement, 'ApplicableTradeTax');
    const headerAllowancesCharges = findAll(settlement, 'SpecifiedTradeAllowanceCharge');
    const notes = findAll(exchangedDoc, 'IncludedNote');
    const paymentTermsNodes = findAll(settlement, 'SpecifiedTradePaymentTerms');

    // 4. Identifiants obligatoires (BT-1, BT-2, BT-3, BT-5, BT-27, BT-30, BT-31, BT-44, BT-47)
    const invoiceNumber = getText(exchangedDoc, 'ID');
    if (invoiceNumber) {
      addCheck(
        'BT-1',
        'identifiants',
        'pass',
        'Numéro de facture (BT-1)',
        'Numéro renseigné : ' + invoiceNumber + '.',
        'EN 16931 BT-1'
      );
    } else {
      addCheck(
        'BT-1',
        'identifiants',
        'error',
        'Numéro de facture (BT-1)',
        'Le numéro de facture (ExchangedDocument/ID) est obligatoire.',
        'EN 16931 BT-1'
      );
    }

    const issueDateNode = findFirst(exchangedDoc, 'IssueDateTime', 'DateTimeString');
    const issueDateRaw = issueDateNode ? issueDateNode.text.trim() : '';
    const issueDateFormat = issueDateNode ? issueDateNode.attrs.format || '' : '';
    const dateCheck = validateDate102(issueDateRaw, issueDateFormat);
    if (dateCheck.valid) {
      if (issueDateFormat === '102') {
        addCheck(
          'BT-2',
          'identifiants',
          'pass',
          'Date d’émission (BT-2)',
          dateCheck.reason,
          'EN 16931 BT-2'
        );
      } else {
        addCheck(
          'BT-2',
          'identifiants',
          'error',
          'Date d’émission (BT-2)',
          'Attribut format="102" manquant sur DateTimeString.',
          'EN 16931 BT-2'
        );
      }
    } else {
      addCheck(
        'BT-2',
        'identifiants',
        'error',
        'Date d’émission (BT-2)',
        dateCheck.reason,
        'EN 16931 BT-2'
      );
    }

    const typeCode = getText(exchangedDoc, 'TypeCode');
    const typeLabel = TYPE_CODE_LABELS[typeCode] || '';
    if (PRIMARY_TYPE_CODES.has(typeCode)) {
      addCheck(
        'BT-3',
        'identifiants',
        'pass',
        'Code type de document (BT-3)',
        'Code ' + typeCode + ' reconnu (' + typeLabel + ').',
        'UNTDID 1001 / BT-3'
      );
    } else if (EXTENDED_EN16931_TYPE_CODES.has(typeCode)) {
      addCheck(
        'BT-3',
        'identifiants',
        'warning',
        'Code type de document (BT-3)',
        'Code ' +
          typeCode +
          (typeLabel ? ' (' + typeLabel + ')' : '') +
          ' valide en EN 16931, hors trio principal français 380 / 381 / 386.',
        'UNTDID 1001 / BT-3'
      );
    } else {
      addCheck(
        'BT-3',
        'identifiants',
        'error',
        'Code type de document (BT-3)',
        typeCode
          ? 'Code type « ' + typeCode + ' » non reconnu (attendus : 380 facture, 381 avoir, 386 acompte).'
          : 'Code type de facture BT-3 absent (380, 381 ou 386 attendu).',
        'UNTDID 1001 / BT-3'
      );
    }

    const currency = getText(settlement, 'InvoiceCurrencyCode').toUpperCase();
    if (/^[A-Z]{3}$/.test(currency)) {
      addCheck(
        'BT-5',
        'identifiants',
        'pass',
        'Devise de la facture (BT-5)',
        'Code devise ISO 4217 valide : ' + currency + '.',
        'EN 16931 BT-5'
      );
    } else {
      addCheck(
        'BT-5',
        'identifiants',
        'error',
        'Devise de la facture (BT-5)',
        currency
          ? 'Code devise invalide : « ' + currency + ' » (3 lettres ISO 4217 attendues, ex. EUR).'
          : 'Devise de la facture BT-5 absente.',
        'EN 16931 BT-5'
      );
    }

    // Pré-détection franchise en base 293 B (nécessaire pour l'exigence BT-31)
    const allNoteText = [
      ...notes.map((n) => getText(n, 'Content')),
      ...paymentTermsNodes.map((p) => getText(p, 'Description')),
    ]
      .filter(Boolean)
      .join('\n');

    const taxBreakdowns = headerTaxes.map((t) => ({
      category: getText(t, 'CategoryCode').toUpperCase(),
      basis: parseAmount(getText(t, 'BasisAmount')),
      calculated: parseAmount(getText(t, 'CalculatedAmount')),
      rate: parseAmount(getText(t, 'RateApplicablePercent')),
      exemptionReason: getText(t, 'ExemptionReason'),
      exemptionReasonCode: getText(t, 'ExemptionReasonCode').toUpperCase(),
    }));

    const has293BText =
      /(?:art(?:icle)?\.?\s*293\s*b\b|293\s*b\s+du\s+cgi|franchise\s+en\s+base|tva\s+non\s+applicable)/i.test(
        allNoteText + '\n' + taxBreakdowns.map((b) => b.exemptionReason).join('\n')
      );
    const hasFranchiseCode = taxBreakdowns.some((b) =>
      b.exemptionReasonCode.startsWith('VATEX-FR-FRANCHISE')
    );
    const hasExemptCategory = taxBreakdowns.some((b) => b.category === 'E');
    const isFranchiseContext = has293BText || hasFranchiseCode;

    // Vendeur : BT-27, BT-30, BT-31
    const sellerName = getText(seller, 'Name');
    const sellerCountry = getText(seller, 'PostalTradeAddress', 'CountryID').toUpperCase();
    const sellerLegalIdNode = findFirst(seller, 'SpecifiedLegalOrganization', 'ID');
    const sellerSirenRaw = sellerLegalIdNode ? sellerLegalIdNode.text.trim() : '';
    const sellerTaxNodes = findAll(seller, 'SpecifiedTaxRegistration', 'ID');
    const sellerVatNode =
      sellerTaxNodes.find((n) => (n.attrs.schemeID || '').toUpperCase() === 'VA') ||
      sellerTaxNodes.find((n) => /^[A-Z]{2}/i.test(n.text.trim())) ||
      null;
    const sellerVatRaw = sellerVatNode ? sellerVatNode.text.trim() : '';

    if (sellerName) {
      addCheck(
        'BT-27',
        'identifiants',
        'pass',
        'Nom du vendeur (BT-27)',
        'Vendeur renseigné : ' + sellerName + '.',
        'EN 16931 BT-27'
      );
    } else {
      addCheck(
        'BT-27',
        'identifiants',
        'error',
        'Nom du vendeur (BT-27)',
        'La raison sociale ou le nom du vendeur est obligatoire.',
        'EN 16931 BT-27'
      );
    }

    const sellerIsFr = !sellerCountry || sellerCountry === 'FR';
    if (sellerIsFr) {
      const sirenResult = validateSiren(sellerSirenRaw);
      if (sirenResult.valid) {
        addCheck(
          'BT-30',
          'identifiants',
          'pass',
          'SIREN vendeur (BT-30)',
          sirenResult.normalized + ' — ' + sirenResult.reason,
          'EN 16931 BT-30 / BR-FR-10'
        );
      } else {
        addCheck(
          'BT-30',
          'identifiants',
          'error',
          'SIREN vendeur (BT-30)',
          sirenResult.reason,
          'EN 16931 BT-30 / BR-FR-10'
        );
      }
    } else if (sellerSirenRaw) {
      addCheck(
        'BT-30',
        'identifiants',
        'pass',
        'Identifiant légal vendeur (BT-30)',
        'Vendeur hors France (' + sellerCountry + ') : identifiant ' + sellerSirenRaw + '.',
        'EN 16931 BT-30'
      );
    }

    if (sellerVatRaw) {
      const vatCheck = validateFrenchVat(
        sellerVatRaw,
        sellerIsFr ? sellerSirenRaw : null
      );
      if (vatCheck.valid) {
        addCheck(
          'BT-31',
          'identifiants',
          'pass',
          'TVA intracommunautaire vendeur (BT-31)',
          vatCheck.normalized + ' — ' + vatCheck.reason,
          'EN 16931 BT-31 / DGFiP'
        );
      } else {
        addCheck(
          'BT-31',
          'identifiants',
          'error',
          'TVA intracommunautaire vendeur (BT-31)',
          vatCheck.reason,
          'EN 16931 BT-31 / DGFiP'
        );
      }
    } else if (isFranchiseContext && hasExemptCategory) {
      addCheck(
        'BT-31',
        'identifiants',
        'pass',
        'TVA intracommunautaire vendeur (BT-31)',
        'Non renseigné — toléré dans le cadre de la franchise en base (art. 293 B du CGI).',
        'EN 16931 BT-31 / Art. 293 B CGI'
      );
    } else if (
      hasExemptCategory &&
      taxBreakdowns.length > 0 &&
      taxBreakdowns.every((b) => b.category === 'E')
    ) {
      addCheck(
        'BT-31',
        'identifiants',
        'pass',
        'TVA intracommunautaire vendeur (BT-31)',
        'Non renseigné — toléré pour une facture entièrement exonérée de TVA (catégorie E).',
        'EN 16931 BT-31 / BR-E-02'
      );
    } else if (sellerIsFr) {
      addCheck(
        'BT-31',
        'identifiants',
        'error',
        'TVA intracommunautaire vendeur (BT-31)',
        'Numéro de TVA intracommunautaire vendeur (schemeID="VA") absent pour un vendeur assujetti.',
        'EN 16931 BT-31'
      );
    }

    // Acheteur : BT-44, BT-47
    const buyerName = getText(buyer, 'Name');
    const buyerCountry = getText(buyer, 'PostalTradeAddress', 'CountryID').toUpperCase();
    const buyerLegalIdNode = findFirst(buyer, 'SpecifiedLegalOrganization', 'ID');
    const buyerSirenRaw = buyerLegalIdNode ? buyerLegalIdNode.text.trim() : '';

    if (buyerName) {
      addCheck(
        'BT-44',
        'identifiants',
        'pass',
        'Nom de l’acheteur (BT-44)',
        'Acheteur renseigné : ' + buyerName + '.',
        'EN 16931 BT-44'
      );
    } else {
      addCheck(
        'BT-44',
        'identifiants',
        'error',
        'Nom de l’acheteur (BT-44)',
        'La raison sociale ou le nom de l’acheteur est obligatoire.',
        'EN 16931 BT-44'
      );
    }

    const buyerIsFr = !buyerCountry || buyerCountry === 'FR';
    if (buyerIsFr) {
      const buyerSirenCheck = validateSiren(buyerSirenRaw);
      if (buyerSirenCheck.valid) {
        addCheck(
          'BT-47',
          'identifiants',
          'pass',
          'SIREN acheteur B2B France (BT-47)',
          buyerSirenCheck.normalized + ' — ' + buyerSirenCheck.reason,
          'Décret 2022-1299 / BT-47'
        );
      } else {
        addCheck(
          'BT-47',
          'identifiants',
          'error',
          'SIREN acheteur B2B France (BT-47)',
          buyerSirenRaw
            ? buyerSirenCheck.reason
            : 'SIREN de l’acheteur (BT-47) absent — obligatoire en B2B France (réforme 2026–2027).',
          'Décret 2022-1299 / BT-47'
        );
      }
    } else {
      addCheck(
        'BT-47',
        'identifiants',
        'pass',
        'Identifiant acheteur (BT-47)',
        'Acheteur situé hors France (' + buyerCountry + ') : contrôle SIREN français non applicable.',
        'EN 16931 BT-47'
      );
    }

    // 5. Cohérence arithmétique (BR-CO-10, BR-CO-13, BR-CO-14, BR-CO-15, BR-CO-16, tolérance 0,01 €)
    const lineTotal = parseAmount(getText(summation, 'LineTotalAmount'));
    const allowanceTotalParsed = parseAmount(getText(summation, 'AllowanceTotalAmount'));
    const chargeTotalParsed = parseAmount(getText(summation, 'ChargeTotalAmount'));
    const allowanceTotal = allowanceTotalParsed !== null ? allowanceTotalParsed : 0;
    const chargeTotal = chargeTotalParsed !== null ? chargeTotalParsed : 0;
    const taxBasisTotal = parseAmount(getText(summation, 'TaxBasisTotalAmount'));

    const taxTotalNodes = findAll(summation, 'TaxTotalAmount');
    const primaryTaxTotalNode =
      taxTotalNodes.find(
        (n) => (n.attrs.currencyID || '').toUpperCase() === currency
      ) || taxTotalNodes[0] || null;
    const taxTotal = primaryTaxTotalNode ? parseAmount(primaryTaxTotalNode.text) : null;

    const grandTotal = parseAmount(getText(summation, 'GrandTotalAmount'));
    const prepaidTotalParsed = parseAmount(getText(summation, 'TotalPrepaidAmount'));
    const roundingParsed = parseAmount(getText(summation, 'RoundingAmount'));
    const prepaidTotal = prepaidTotalParsed !== null ? prepaidTotalParsed : 0;
    const roundingAmount = roundingParsed !== null ? roundingParsed : 0;
    const duePayable = parseAmount(getText(summation, 'DuePayableAmount'));

    // BR-CO-10 : Somme des montants nets de lignes = LineTotalAmount
    if (lines.length > 0) {
      let sumLines = 0;
      let missingLineAmount = false;
      for (const line of lines) {
        const amt = parseAmount(
          getText(
            line,
            'SpecifiedLineTradeSettlement',
            'SpecifiedTradeSettlementLineMonetarySummation',
            'LineTotalAmount'
          )
        );
        if (amt === null) {
          missingLineAmount = true;
        } else {
          sumLines += amt;
        }
      }
      sumLines = round2(sumLines);

      if (missingLineAmount) {
        addCheck(
          'BR-CO-10',
          'arithmetique',
          'error',
          'Somme des lignes (BR-CO-10)',
          'Une ou plusieurs lignes de facture ne contiennent pas de montant net (LineTotalAmount BT-131).',
          'EN 16931 BR-CO-10'
        );
      } else if (lineTotal === null) {
        addCheck(
          'BR-CO-10',
          'arithmetique',
          'error',
          'Somme des lignes (BR-CO-10)',
          'Le total des lignes d’en-tête (LineTotalAmount BT-106) est absent.',
          'EN 16931 BR-CO-10'
        );
      } else if (nearlyEqual(sumLines, lineTotal)) {
        addCheck(
          'BR-CO-10',
          'arithmetique',
          'pass',
          'Somme des lignes (BR-CO-10)',
          'Somme des ' +
            lines.length +
            ' ligne(s) (' +
            formatCurrency(sumLines, currency) +
            ') égale à LineTotalAmount (' +
            formatCurrency(lineTotal, currency) +
            ').',
          'EN 16931 BR-CO-10'
        );
      } else {
        addCheck(
          'BR-CO-10',
          'arithmetique',
          'error',
          'Somme des lignes (BR-CO-10)',
          'Écart détecté : somme des lignes = ' +
            formatCurrency(sumLines, currency) +
            ', mais LineTotalAmount = ' +
            formatCurrency(lineTotal, currency) +
            ' (tolérance 0,01).',
          'EN 16931 BR-CO-10'
        );
      }
    } else if (profile.code === 'EN 16931' || profile.code === 'BASIC' || profile.code === 'EXTENDED') {
      addCheck(
        'BR-CO-10',
        'arithmetique',
        'error',
        'Somme des lignes (BR-CO-10)',
        'Aucune ligne de facture (IncludedSupplyChainTradeLineItem) détectée pour le profil ' +
          profile.label +
          '.',
        'EN 16931 BR-CO-10'
      );
    }

    // Vérification remises / frais document si présents
    if (headerAllowancesCharges.length > 0) {
      let sumAllowances = 0;
      let sumCharges = 0;
      for (const ac of headerAllowancesCharges) {
        const ind = getText(ac, 'ChargeIndicator', 'Indicator').toLowerCase();
        const amt = parseAmount(getText(ac, 'ActualAmount'));
        if (amt === null) continue;
        if (ind === 'true') sumCharges += amt;
        else if (ind === 'false') sumAllowances += amt;
      }
      if (allowanceTotalParsed !== null && !nearlyEqual(round2(sumAllowances), allowanceTotal)) {
        addCheck(
          'BR-CO-11',
          'arithmetique',
          'error',
          'Somme des remises document (BR-CO-11)',
          'Somme des remises (' +
            formatCurrency(round2(sumAllowances), currency) +
            ') différente de AllowanceTotalAmount (' +
            formatCurrency(allowanceTotal, currency) +
            ').',
          'EN 16931 BR-CO-11'
        );
      }
      if (chargeTotalParsed !== null && !nearlyEqual(round2(sumCharges), chargeTotal)) {
        addCheck(
          'BR-CO-12',
          'arithmetique',
          'error',
          'Somme des frais document (BR-CO-12)',
          'Somme des frais (' +
            formatCurrency(round2(sumCharges), currency) +
            ') différente de ChargeTotalAmount (' +
            formatCurrency(chargeTotal, currency) +
            ').',
          'EN 16931 BR-CO-12'
        );
      }
    }

    // BR-CO-13 : TaxBasisTotalAmount = LineTotalAmount - AllowanceTotalAmount + ChargeTotalAmount
    if (taxBasisTotal === null) {
      addCheck(
        'BR-CO-13',
        'arithmetique',
        'error',
        'Base HT totale (BR-CO-13)',
        'Le montant total hors taxe (TaxBasisTotalAmount BT-109) est absent.',
        'EN 16931 BR-CO-13'
      );
    } else if (lineTotal !== null) {
      const expectedBasis = round2(lineTotal - allowanceTotal + chargeTotal);
      const basisBreakdowns = taxBreakdowns.filter((b) => b.basis !== null);
      const sumBreakdownBasis =
        basisBreakdowns.length > 0
          ? round2(basisBreakdowns.reduce((acc, b) => acc + b.basis, 0))
          : null;

      if (!nearlyEqual(taxBasisTotal, expectedBasis)) {
        addCheck(
          'BR-CO-13',
          'arithmetique',
          'error',
          'Base HT totale (BR-CO-13)',
          'TaxBasisTotalAmount (' +
            formatCurrency(taxBasisTotal, currency) +
            ') ne correspond pas à LineTotal - Remises + Frais (' +
            formatCurrency(expectedBasis, currency) +
            ').',
          'EN 16931 BR-CO-13'
        );
      } else if (sumBreakdownBasis !== null && !nearlyEqual(sumBreakdownBasis, taxBasisTotal)) {
        addCheck(
          'BR-CO-13',
          'arithmetique',
          'error',
          'Base HT totale (BR-CO-13)',
          'La somme des bases de ventilation TVA (' +
            formatCurrency(sumBreakdownBasis, currency) +
            ') ne correspond pas à TaxBasisTotalAmount (' +
            formatCurrency(taxBasisTotal, currency) +
            ').',
          'EN 16931 BR-CO-13'
        );
      } else {
        addCheck(
          'BR-CO-13',
          'arithmetique',
          'pass',
          'Base HT totale (BR-CO-13)',
          'Base HT cohérente : ' + formatCurrency(taxBasisTotal, currency) + '.',
          'EN 16931 BR-CO-13'
        );
      }
    } else {
      // Profil MINIMUM où LineTotalAmount peut être omis
      addCheck(
        'BR-CO-13',
        'arithmetique',
        'pass',
        'Base HT totale (BR-CO-13)',
        'Base HT déclarée : ' + formatCurrency(taxBasisTotal, currency) + '.',
        'EN 16931 BR-CO-13'
      );
    }

    // BR-CO-14 : TaxTotalAmount = somme des TVA ventilées (+ cohérence base × taux)
    if (taxTotal === null) {
      addCheck(
        'BR-CO-14',
        'arithmetique',
        'error',
        'Total TVA (BR-CO-14)',
        'Le montant total de TVA (TaxTotalAmount BT-110) est absent.',
        'EN 16931 BR-CO-14'
      );
    } else if (taxBreakdowns.length > 0) {
      const sumTaxCalc = round2(
        taxBreakdowns.reduce((acc, b) => acc + (b.calculated !== null ? b.calculated : 0), 0)
      );
      let rateMismatchMsg = '';
      for (const b of taxBreakdowns) {
        if (b.basis !== null && b.rate !== null && b.calculated !== null) {
          const expectedLineTax = round2((b.basis * b.rate) / 100);
          if (!nearlyEqual(b.calculated, expectedLineTax)) {
            rateMismatchMsg =
              'Ventilation TVA catégorie ' +
              (b.category || '?') +
              ' (' +
              b.rate +
              ' %) : attendu ' +
              formatCurrency(expectedLineTax, currency) +
              ', déclaré ' +
              formatCurrency(b.calculated, currency) +
              '.';
            break;
          }
        }
      }

      if (!nearlyEqual(taxTotal, sumTaxCalc)) {
        addCheck(
          'BR-CO-14',
          'arithmetique',
          'error',
          'Total TVA (BR-CO-14)',
          'TaxTotalAmount (' +
            formatCurrency(taxTotal, currency) +
            ') diffère de la somme des ventilations TVA (' +
            formatCurrency(sumTaxCalc, currency) +
            ').',
          'EN 16931 BR-CO-14'
        );
      } else if (rateMismatchMsg) {
        addCheck(
          'BR-CO-14',
          'arithmetique',
          'error',
          'Total TVA (BR-CO-14)',
          rateMismatchMsg,
          'EN 16931 BR-CO-14'
        );
      } else {
        addCheck(
          'BR-CO-14',
          'arithmetique',
          'pass',
          'Total TVA (BR-CO-14)',
          'Total TVA cohérent avec les ventilations : ' + formatCurrency(taxTotal, currency) + '.',
          'EN 16931 BR-CO-14'
        );
      }
    } else {
      addCheck(
        'BR-CO-14',
        'arithmetique',
        'pass',
        'Total TVA (BR-CO-14)',
        'Total TVA déclaré : ' + formatCurrency(taxTotal, currency) + '.',
        'EN 16931 BR-CO-14'
      );
    }

    // BR-CO-15 : GrandTotalAmount (TTC) = TaxBasisTotalAmount (HT) + TaxTotalAmount (TVA)
    if (grandTotal === null) {
      addCheck(
        'BR-CO-15',
        'arithmetique',
        'error',
        'Total TTC (BR-CO-15)',
        'Le montant TTC (GrandTotalAmount BT-112) est absent.',
        'EN 16931 BR-CO-15'
      );
    } else if (taxBasisTotal !== null && taxTotal !== null) {
      const expectedTtc = round2(taxBasisTotal + taxTotal);
      if (nearlyEqual(grandTotal, expectedTtc)) {
        addCheck(
          'BR-CO-15',
          'arithmetique',
          'pass',
          'Total TTC (BR-CO-15)',
          'TTC cohérent : ' +
            formatCurrency(taxBasisTotal, currency) +
            ' HT + ' +
            formatCurrency(taxTotal, currency) +
            ' TVA = ' +
            formatCurrency(grandTotal, currency) +
            ' TTC.',
          'EN 16931 BR-CO-15'
        );
      } else {
        addCheck(
          'BR-CO-15',
          'arithmetique',
          'error',
          'Total TTC (BR-CO-15)',
          'Incohérence TTC : HT (' +
            formatCurrency(taxBasisTotal, currency) +
            ') + TVA (' +
            formatCurrency(taxTotal, currency) +
            ') = ' +
            formatCurrency(expectedTtc, currency) +
            ', mais GrandTotalAmount = ' +
            formatCurrency(grandTotal, currency) +
            '.',
          'EN 16931 BR-CO-15'
        );
      }
    }

    // BR-CO-16 : DuePayableAmount = GrandTotalAmount - TotalPrepaidAmount + RoundingAmount
    if (duePayable === null) {
      addCheck(
        'BR-CO-16',
        'arithmetique',
        'error',
        'Net à payer (BR-CO-16)',
        'Le net à payer (DuePayableAmount BT-115) est absent.',
        'EN 16931 BR-CO-16'
      );
    } else if (grandTotal !== null) {
      const expectedDue = round2(grandTotal - prepaidTotal + roundingAmount);
      if (nearlyEqual(duePayable, expectedDue)) {
        addCheck(
          'BR-CO-16',
          'arithmetique',
          'pass',
          'Net à payer (BR-CO-16)',
          'Net à payer cohérent : ' + formatCurrency(duePayable, currency) + '.',
          'EN 16931 BR-CO-16'
        );
      } else {
        addCheck(
          'BR-CO-16',
          'arithmetique',
          'error',
          'Net à payer (BR-CO-16)',
          'Incohérence net à payer : attendu ' +
            formatCurrency(expectedDue, currency) +
            ' (TTC − acompte + arrondi), déclaré ' +
            formatCurrency(duePayable, currency) +
            '.',
          'EN 16931 BR-CO-16'
        );
      }
    }

    // 6. Cohérence franchise en base de TVA — Art. 293 B du CGI
    if (isFranchiseContext) {
      const franchiseIssues = [];

      if (taxBreakdowns.length === 0) {
        franchiseIssues.push(
          'Mention de franchise en base (art. 293 B) détectée mais aucune ventilation ApplicableTradeTax (CategoryCode="E") n’est présente.'
        );
      } else {
        const nonExemptWithFranchise = taxBreakdowns.filter(
          (b) =>
            b.category !== 'E' &&
            (b.exemptionReasonCode.startsWith('VATEX-FR-FRANCHISE') ||
              /293\s*b|franchise\s+en\s+base|tva\s+non\s+applicable/i.test(b.exemptionReason))
        );
        if (nonExemptWithFranchise.length > 0) {
          franchiseIssues.push(
            'La franchise en base art. 293 B requiert CategoryCode = "E" (catégorie trouvée : ' +
              nonExemptWithFranchise.map((b) => b.category || 'vide').join(', ') +
              ').'
          );
        }

        if ((has293BText || hasFranchiseCode) && !hasExemptCategory) {
          franchiseIssues.push(
            'Franchise en base 293 B mentionnée sans ventilation TVA en catégorie "E".'
          );
        }

        const exemptBreakdowns = taxBreakdowns.filter((b) => b.category === 'E');
        for (const eb of exemptBreakdowns) {
          if (eb.calculated !== null && !nearlyEqual(eb.calculated, 0, 0.001)) {
            franchiseIssues.push(
              'Une ventilation catégorie "E" doit afficher une TVA à 0,00 (valeur trouvée : ' +
                formatCurrency(eb.calculated, currency) +
                ').'
            );
          }
          if (eb.rate !== null && !nearlyEqual(eb.rate, 0, 0.001)) {
            franchiseIssues.push(
              'Une ventilation catégorie "E" doit afficher un taux à 0 % (taux trouvé : ' +
                eb.rate +
                ' %).'
            );
          }
          if (!eb.exemptionReason && !eb.exemptionReasonCode) {
            franchiseIssues.push(
              'Motif et code d’exonération absents pour la catégorie "E" (attendu : VATEX-FR-FRANCHISE et mention art. 293 B du CGI).'
            );
          } else if (
            has293BText &&
            eb.exemptionReasonCode &&
            eb.exemptionReasonCode !== 'VATEX-FR-FRANCHISE'
          ) {
            franchiseIssues.push(
              'Code d’exonération inattendu pour la franchise 293 B : « ' +
                eb.exemptionReasonCode +
                ' » (attendu : VATEX-FR-FRANCHISE).'
            );
          } else if (has293BText && !eb.exemptionReasonCode) {
            franchiseIssues.push(
              'Code d’exonération VATEX-FR-FRANCHISE recommandé/requis avec la mention art. 293 B du CGI.'
            );
          }
        }

        if ((has293BText || hasFranchiseCode) && taxTotal !== null && !nearlyEqual(taxTotal, 0, 0.001)) {
          franchiseIssues.push(
            'Le total TVA (BT-110) doit être égal à 0,00 en franchise en base art. 293 B (déclaré : ' +
              formatCurrency(taxTotal, currency) +
              ').'
          );
        }
      }

      if (franchiseIssues.length === 0) {
        addCheck(
          'FR-293B',
          'tva-293b',
          'pass',
          'Franchise en base de TVA (art. 293 B du CGI)',
          'Codification cohérente : CategoryCode = E, TVA = 0,00 et motif/code VATEX-FR-FRANCHISE présents.',
          'CGI art. 293 B / BR-E-10'
        );
      } else {
        addCheck(
          'FR-293B',
          'tva-293b',
          'error',
          'Franchise en base de TVA (art. 293 B du CGI)',
          franchiseIssues.join(' '),
          'CGI art. 293 B / BR-E-10'
        );
      }
    } else if (hasExemptCategory) {
      // Contrôle générique EN 16931 BR-E-10 pour toute exonération de TVA hors franchise 293 B
      const exemptIssues = [];
      const exemptBreakdowns = taxBreakdowns.filter((b) => b.category === 'E');

      for (const eb of exemptBreakdowns) {
        if (eb.calculated !== null && !nearlyEqual(eb.calculated, 0, 0.001)) {
          exemptIssues.push(
            'Une ventilation exonérée (catégorie "E") doit afficher une TVA à 0,00 (valeur trouvée : ' +
              formatCurrency(eb.calculated, currency) +
              ').'
          );
        }
        if (eb.rate !== null && !nearlyEqual(eb.rate, 0, 0.001)) {
          exemptIssues.push(
            'Une ventilation exonérée (catégorie "E") doit afficher un taux à 0 % (taux trouvé : ' +
              eb.rate +
              ' %).'
          );
        }
        if (!eb.exemptionReason && !eb.exemptionReasonCode) {
          exemptIssues.push(
            'Un motif (BT-120) ou un code d’exonération (BT-121) est requis pour toute ventilation en catégorie "E".'
          );
        }
      }

      if (exemptIssues.length === 0) {
        addCheck(
          'BR-E-10',
          'tva-exoneration',
          'pass',
          'Exonération de TVA (catégorie E — BR-E-10)',
          'Ventilation exonérée cohérente : CategoryCode = E, TVA = 0,00 et motif ou code d’exonération renseigné.',
          'EN 16931 BR-E-10'
        );
      } else {
        addCheck(
          'BR-E-10',
          'tva-exoneration',
          'error',
          'Exonération de TVA (catégorie E — BR-E-10)',
          exemptIssues.join(' '),
          'EN 16931 BR-E-10'
        );
      }
    }

    // 7. Points de vigilance mentions obligatoires françaises 2026–2027
    const hasIndemnite40 =
      /(?:indemnit[ée]\s+forfaitaire|frais\s+de\s+recouvrement|d\.?\s*441-5|l\.?\s*441-10)/i.test(
        allNoteText
      ) && /\b40\b/.test(allNoteText);

    if (hasIndemnite40) {
      addCheck(
        'FR-MENTION-40',
        'mentions-fr',
        'pass',
        'Indemnité forfaitaire de recouvrement de 40 €',
        'Mention de l’indemnité forfaitaire de 40 € détectée dans les notes ou conditions de règlement.',
        'Code de commerce art. D. 441-5'
      );
    } else {
      addCheck(
        'FR-MENTION-40',
        'mentions-fr',
        'warning',
        'Indemnité forfaitaire de recouvrement de 40 €',
        'Mention non détectée (ex. : « Indemnité forfaitaire pour frais de recouvrement en cas de retard de paiement : 40 € — art. D. 441-5 C. com. »). Obligatoire sur toute facture B2B en France.',
        'Code de commerce art. D. 441-5'
      );
    }

    const hasPenalitesRetard =
      /(?:p[ée]nalit[ée]s?\s+de\s+retard|taux\s+d[’']?int[ée]r[êe]t|taux\s+bce|int[ée]r[êe]ts?\s+de\s+retard|taux\s+l[ée]gal)/i.test(
        allNoteText
      );

    if (hasPenalitesRetard) {
      addCheck(
        'FR-MENTION-RETARD',
        'mentions-fr',
        'pass',
        'Pénalités de retard et conditions de paiement',
        'Clause de pénalités de retard détectée dans les notes ou conditions de règlement.',
        'Code de commerce art. L. 441-9'
      );
    } else {
      addCheck(
        'FR-MENTION-RETARD',
        'mentions-fr',
        'warning',
        'Pénalités de retard et conditions de paiement',
        'Aucune mention de taux de pénalités de retard détectée (obligatoire en B2B avec les conditions d’escompte ou son absence).',
        'Code de commerce art. L. 441-9'
      );
    }

    const hasNatureOperation =
      /(?:livraison\s+de\s+biens|prestation\s+de\s+services|op[ée]rations?\s+mixtes?|cat[ée]gorie\s+d[’']?op[ée]ration|nature\s+de\s+l[’']?op[ée]ration)/i.test(
        allNoteText
      ) || /^(?:B[1-7]|S[1-7]|M[1-4])\b/i.test(businessProcessId);

    if (hasNatureOperation) {
      addCheck(
        'FR-MENTION-NATURE',
        'mentions-fr',
        'pass',
        'Nature de l’opération (réforme 2026–2027)',
        'Catégorie d’opération détectée (livraison de biens, prestation de services ou opération mixte).',
        'Décret n° 2022-1299 / CGI art. 242 nonies A'
      );
    } else {
      addCheck(
        'FR-MENTION-NATURE',
        'mentions-fr',
        'warning',
        'Nature de l’opération (réforme 2026–2027)',
        'Mention non détectée : indiquer explicitement « Livraison de biens », « Prestation de services » ou « Opération mixte » (ou le cadre de facturation BT-23 B1/S1/M1).',
        'Décret n° 2022-1299 / CGI art. 242 nonies A'
      );
    }

    const summary = {
      invoiceNumber,
      issueDate: dateCheck.valid ? dateCheck.formatted : issueDateRaw,
      issueDateRaw,
      typeCode,
      typeLabel,
      currency,
      sellerName,
      sellerSiren: sellerSirenRaw,
      sellerVat: sellerVatRaw,
      sellerCountry,
      buyerName,
      buyerSiren: buyerSirenRaw,
      buyerCountry,
      lineCount: lines.length,
      lineTotal,
      allowanceTotal,
      chargeTotal,
      taxBasisTotal,
      taxTotal,
      grandTotal,
      prepaidTotal,
      roundingAmount,
      duePayable,
      isFranchise293B: isFranchiseContext,
    };

    return finalize(profile, summary);
  }

  /* =========================================================================
   * 6. Factures de démonstration intégrées (1 clic)
   * ========================================================================= */

  const DEMO_VALID_XML = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice
  xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:BusinessProcessSpecifiedDocumentContextParameter>
      <ram:ID>S1</ram:ID>
    </ram:BusinessProcessSpecifiedDocumentContextParameter>
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>urn:cen.eu:en16931:2017</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>FA-2026-0412</ram:ID>
    <ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime>
      <udt:DateTimeString format="102">20261015</udt:DateTimeString>
    </ram:IssueDateTime>
    <ram:IncludedNote>
      <ram:Content>Nature de l'opération : Prestation de services.</ram:Content>
      <ram:SubjectCode>AAI</ram:SubjectCode>
    </ram:IncludedNote>
    <ram:IncludedNote>
      <ram:Content>Pénalités de retard : 3 fois le taux d'intérêt légal. Pas d'escompte pour paiement anticipé.</ram:Content>
      <ram:SubjectCode>PMD</ram:SubjectCode>
    </ram:IncludedNote>
    <ram:IncludedNote>
      <ram:Content>Indemnité forfaitaire pour frais de recouvrement en cas de retard de paiement : 40 EUR (art. D. 441-5 C. com.).</ram:Content>
      <ram:SubjectCode>PMT</ram:SubjectCode>
    </ram:IncludedNote>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument>
        <ram:LineID>1</ram:LineID>
      </ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct>
        <ram:Name>Audit de conformité facturation électronique</ram:Name>
      </ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement>
        <ram:NetPriceProductTradePrice>
          <ram:ChargeAmount>1200.00</ram:ChargeAmount>
        </ram:NetPriceProductTradePrice>
      </ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery>
        <ram:BilledQuantity unitCode="C62">1</ram:BilledQuantity>
      </ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:ApplicableTradeTax>
          <ram:TypeCode>VAT</ram:TypeCode>
          <ram:CategoryCode>S</ram:CategoryCode>
          <ram:RateApplicablePercent>20.00</ram:RateApplicablePercent>
        </ram:ApplicableTradeTax>
        <ram:SpecifiedTradeSettlementLineMonetarySummation>
          <ram:LineTotalAmount>1200.00</ram:LineTotalAmount>
        </ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument>
        <ram:LineID>2</ram:LineID>
      </ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct>
        <ram:Name>Paramétrage flux XML Factur-X EN 16931</ram:Name>
      </ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement>
        <ram:NetPriceProductTradePrice>
          <ram:ChargeAmount>650.00</ram:ChargeAmount>
        </ram:NetPriceProductTradePrice>
      </ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery>
        <ram:BilledQuantity unitCode="C62">1</ram:BilledQuantity>
      </ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:ApplicableTradeTax>
          <ram:TypeCode>VAT</ram:TypeCode>
          <ram:CategoryCode>S</ram:CategoryCode>
          <ram:RateApplicablePercent>20.00</ram:RateApplicablePercent>
        </ram:ApplicableTradeTax>
        <ram:SpecifiedTradeSettlementLineMonetarySummation>
          <ram:LineTotalAmount>650.00</ram:LineTotalAmount>
        </ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:SellerTradeParty>
        <ram:Name>Atelier Hexagone Conseil SAS</ram:Name>
        <ram:SpecifiedLegalOrganization>
          <ram:ID schemeID="0002">732829320</ram:ID>
        </ram:SpecifiedLegalOrganization>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>75009</ram:PostcodeCode>
          <ram:LineOne>18 rue de la Victoire</ram:LineOne>
          <ram:CityName>Paris</ram:CityName>
          <ram:CountryID>FR</ram:CountryID>
        </ram:PostalTradeAddress>
        <ram:SpecifiedTaxRegistration>
          <ram:ID schemeID="VA">FR44732829320</ram:ID>
        </ram:SpecifiedTaxRegistration>
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>Maison Vermeer &amp; Associés SARL</ram:Name>
        <ram:SpecifiedLegalOrganization>
          <ram:ID schemeID="0002">552100554</ram:ID>
        </ram:SpecifiedLegalOrganization>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>69002</ram:PostcodeCode>
          <ram:LineOne>42 rue de la République</ram:LineOne>
          <ram:CityName>Lyon</ram:CityName>
          <ram:CountryID>FR</ram:CountryID>
        </ram:PostalTradeAddress>
      </ram:BuyerTradeParty>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeDelivery />
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:ApplicableTradeTax>
        <ram:CalculatedAmount>370.00</ram:CalculatedAmount>
        <ram:TypeCode>VAT</ram:TypeCode>
        <ram:BasisAmount>1850.00</ram:BasisAmount>
        <ram:CategoryCode>S</ram:CategoryCode>
        <ram:RateApplicablePercent>20.00</ram:RateApplicablePercent>
      </ram:ApplicableTradeTax>
      <ram:SpecifiedTradePaymentTerms>
        <ram:Description>Règlement à 30 jours date de facture.</ram:Description>
      </ram:SpecifiedTradePaymentTerms>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>1850.00</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>1850.00</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="EUR">370.00</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>2220.00</ram:GrandTotalAmount>
        <ram:DuePayableAmount>2220.00</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

  const DEMO_ANOMALIES_XML = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice
  xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>urn:cen.eu:en16931:2017</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>FA-2026-ERR-09</ram:ID>
    <ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime>
      <udt:DateTimeString format="102">20261104</udt:DateTimeString>
    </ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument>
        <ram:LineID>1</ram:LineID>
      </ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct>
        <ram:Name>Maintenance logicielle annuelle</ram:Name>
      </ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeSettlement>
        <ram:ApplicableTradeTax>
          <ram:TypeCode>VAT</ram:TypeCode>
          <ram:CategoryCode>S</ram:CategoryCode>
          <ram:RateApplicablePercent>20.00</ram:RateApplicablePercent>
        </ram:ApplicableTradeTax>
        <ram:SpecifiedTradeSettlementLineMonetarySummation>
          <ram:LineTotalAmount>1000.00</ram:LineTotalAmount>
        </ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:SellerTradeParty>
        <ram:Name>Studio Exemple SARL</ram:Name>
        <ram:SpecifiedLegalOrganization>
          <ram:ID schemeID="0002">732829321</ram:ID>
        </ram:SpecifiedLegalOrganization>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>33000</ram:PostcodeCode>
          <ram:CityName>Bordeaux</ram:CityName>
          <ram:CountryID>FR</ram:CountryID>
        </ram:PostalTradeAddress>
        <ram:SpecifiedTaxRegistration>
          <ram:ID schemeID="VA">FR99732829321</ram:ID>
        </ram:SpecifiedTaxRegistration>
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>Client B2B France SAS</ram:Name>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>44000</ram:PostcodeCode>
          <ram:CityName>Nantes</ram:CityName>
          <ram:CountryID>FR</ram:CountryID>
        </ram:PostalTradeAddress>
      </ram:BuyerTradeParty>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeDelivery />
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:ApplicableTradeTax>
        <ram:CalculatedAmount>200.00</ram:CalculatedAmount>
        <ram:TypeCode>VAT</ram:TypeCode>
        <ram:BasisAmount>1000.00</ram:BasisAmount>
        <ram:CategoryCode>S</ram:CategoryCode>
        <ram:RateApplicablePercent>20.00</ram:RateApplicablePercent>
      </ram:ApplicableTradeTax>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>1000.00</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>1000.00</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="EUR">200.00</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>1250.00</ram:GrandTotalAmount>
        <ram:DuePayableAmount>1250.00</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

  const DEMO_INVOICES = Object.freeze({
    valid: DEMO_VALID_XML,
    anomalies: DEMO_ANOMALIES_XML,
  });

  /* =========================================================================
   * 7. Interface navigateur (initialisée uniquement si DOM présent)
   * ========================================================================= */

  function createEl(doc, tag, className, text) {
    const el = doc.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }

  function renderReport(doc, container, report, sourceLabel) {
    container.textContent = '';
    container.hidden = false;

    // Bandeau de statut global
    const hasWarnings = report.counts.warnings > 0;
    const statusClass =
      report.status === 'FAIL'
        ? 'status-banner status-banner--error'
        : hasWarnings
          ? 'status-banner status-banner--warning'
          : 'status-banner status-banner--pass';

    const statusBadgeText =
      report.status === 'FAIL'
        ? 'ANOMALIES DÉTECTÉES'
        : hasWarnings
          ? 'PRÉ-CONTRÔLE VALIDE AVEC AVERTISSEMENTS'
          : 'PRÉ-CONTRÔLE VALIDE (EN 16931 / FR)';

    const banner = createEl(doc, 'div', statusClass);
    banner.setAttribute('role', 'status');

    const bannerHead = createEl(doc, 'div', 'status-banner__head');
    bannerHead.appendChild(createEl(doc, 'span', 'status-pill', statusBadgeText));
    bannerHead.appendChild(createEl(doc, 'span', 'status-source', sourceLabel));
    banner.appendChild(bannerHead);

    const summaryLine =
      report.counts.errors +
      ' erreur(s) · ' +
      report.counts.warnings +
      ' point(s) de vigilance · ' +
      report.counts.passed +
      ' contrôle(s) validé(s)';
    banner.appendChild(createEl(doc, 'p', 'status-banner__counts', summaryLine));
    container.appendChild(banner);

    // Carte de synthèse : Profil + Totaux HT / TVA / TTC
    const grid = createEl(doc, 'div', 'report-metrics');
    const metrics = [
      { label: 'Profil détecté', value: report.profile.label || 'Inconnu' },
      {
        label: 'Facture',
        value:
          (report.summary.invoiceNumber || '—') +
          (report.summary.issueDate ? ' · ' + report.summary.issueDate : ''),
      },
      {
        label: 'Total HT',
        value: formatCurrency(report.summary.taxBasisTotal, report.summary.currency),
      },
      {
        label: 'Total TVA',
        value: formatCurrency(report.summary.taxTotal, report.summary.currency),
      },
      {
        label: 'Total TTC',
        value: formatCurrency(report.summary.grandTotal, report.summary.currency),
      },
      {
        label: 'Net à payer',
        value: formatCurrency(report.summary.duePayable, report.summary.currency),
      },
    ];

    for (const m of metrics) {
      const card = createEl(doc, 'div', 'metric-card');
      card.appendChild(createEl(doc, 'span', 'metric-card__label', m.label));
      card.appendChild(createEl(doc, 'strong', 'metric-card__value', m.value));
      grid.appendChild(card);
    }
    container.appendChild(grid);

    // Groupes de résultats : Erreurs -> Avertissements -> Validés
    const groups = [
      {
        key: 'error',
        heading: 'Erreurs bloquantes (' + report.errors.length + ')',
        badge: 'ERREUR',
        items: report.errors,
      },
      {
        key: 'warning',
        heading: 'Points de vigilance 2026–2027 (' + report.warnings.length + ')',
        badge: 'VIGILANCE',
        items: report.warnings,
      },
      {
        key: 'pass',
        heading: 'Contrôles validés (' + report.passed.length + ')',
        badge: 'VALIDE',
        items: report.passed,
      },
    ];

    for (const group of groups) {
      if (group.items.length === 0) continue;
      const section = createEl(doc, 'div', 'check-group check-group--' + group.key);
      section.appendChild(createEl(doc, 'h3', 'check-group__title', group.heading));
      const list = createEl(doc, 'ul', 'check-list');

      for (const item of group.items) {
        const li = createEl(doc, 'li', 'check-item check-item--' + item.severity);
        const top = createEl(doc, 'div', 'check-item__top');
        top.appendChild(createEl(doc, 'span', 'check-badge check-badge--' + item.severity, group.badge));
        top.appendChild(createEl(doc, 'code', 'check-code', item.id));
        top.appendChild(createEl(doc, 'strong', 'check-title', item.title));
        if (item.reference) {
          top.appendChild(createEl(doc, 'span', 'check-ref', item.reference));
        }
        li.appendChild(top);
        li.appendChild(createEl(doc, 'p', 'check-message', item.message));
        list.appendChild(li);
      }

      section.appendChild(list);
      container.appendChild(section);
    }

    // Actions post-analyse (export JSON local + réinitialisation)
    const actions = createEl(doc, 'div', 'report-actions');
    const btnJson = createEl(doc, 'button', 'btn btn--secondary', 'Exporter le rapport (.json)');
    btnJson.type = 'button';
    btnJson.addEventListener('click', function () {
      const payload = JSON.stringify(
        {
          source: sourceLabel,
          analyzedAt: new Date().toISOString(),
          ...report,
        },
        null,
        2
      );
      const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = doc.createElement('a');
      a.href = url;
      a.download = 'rapport-factur-x.json';
      doc.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    });

    const btnReset = createEl(doc, 'button', 'btn btn--ghost', 'Effacer le rapport');
    btnReset.type = 'button';
    btnReset.addEventListener('click', function () {
      container.textContent = '';
      container.hidden = true;
    });

    actions.appendChild(btnJson);
    actions.appendChild(btnReset);
    container.appendChild(actions);
  }

  function renderNoticeError(doc, container, title, message, sourceLabel) {
    container.textContent = '';
    container.hidden = false;
    const banner = createEl(doc, 'div', 'status-banner status-banner--error');
    banner.setAttribute('role', 'alert');
    const head = createEl(doc, 'div', 'status-banner__head');
    head.appendChild(createEl(doc, 'span', 'status-pill', title));
    if (sourceLabel) {
      head.appendChild(createEl(doc, 'span', 'status-source', sourceLabel));
    }
    banner.appendChild(head);
    banner.appendChild(createEl(doc, 'p', 'status-banner__counts', message));
    container.appendChild(banner);
  }

  function initValidatorUI(doc) {
    if (!doc) return;
    applyPartnerLinks(doc, PARTNER_LINKS);

    const dropzone = doc.getElementById('dropzone');
    const fileInput = doc.getElementById('file-input');
    const btnSelectFile = doc.getElementById('btn-select-file');
    const btnDemoValid = doc.getElementById('btn-demo-valid');
    const btnDemoInvalid = doc.getElementById('btn-demo-invalid');
    const xmlTextarea = doc.getElementById('xml-paste-input');
    const btnValidatePaste = doc.getElementById('btn-validate-paste');
    const resultsContainer = doc.getElementById('validation-results');

    if (!resultsContainer) return;

    async function handleFile(file) {
      if (!file) return;
      const nameLower = (file.name || '').toLowerCase();
      const isPdf = nameLower.endsWith('.pdf') || file.type === 'application/pdf';

      if (isPdf) {
        try {
          const buffer = await file.arrayBuffer();
          const extracted = await extractFacturXXmlFromPdf(buffer);
          if (!extracted.ok) {
            renderNoticeError(doc, resultsContainer, 'PDF SANS XML FACTUR-X', extracted.message, file.name);
            return;
          }
          const report = validateFacturX(extracted.xml);
          const detail =
            file.name +
            ' (' +
            extracted.filename +
            (extracted.compressed ? ', FlateDecode' : '') +
            ')';
          renderReport(doc, resultsContainer, report, detail);
        } catch (err) {
          renderNoticeError(
            doc,
            resultsContainer,
            'ERREUR LECTURE PDF',
            'Impossible de lire le fichier PDF localement : ' + (err && err.message ? err.message : 'erreur inconnue'),
            file.name
          );
        }
        return;
      }

      if (nameLower.endsWith('.xml') || file.type.includes('xml') || file.type === 'text/plain') {
        try {
          const xmlText = await file.text();
          const report = validateFacturX(xmlText);
          renderReport(doc, resultsContainer, report, file.name);
        } catch (err) {
          renderNoticeError(
            doc,
            resultsContainer,
            'ERREUR LECTURE XML',
            'Impossible de lire le fichier XML localement.',
            file.name
          );
        }
        return;
      }

      renderNoticeError(
        doc,
        resultsContainer,
        'FORMAT NON PRIS EN CHARGE',
        'Veuillez sélectionner un fichier .xml (Factur-X / CII) ou .pdf (PDF/A-3 avec XML embarqué).',
        file.name
      );
    }

    if (btnSelectFile && fileInput) {
      btnSelectFile.addEventListener('click', function () {
        fileInput.click();
      });
    }

    if (fileInput) {
      fileInput.addEventListener('change', function () {
        if (fileInput.files && fileInput.files[0]) {
          handleFile(fileInput.files[0]);
          fileInput.value = '';
        }
      });
    }

    if (dropzone) {
      dropzone.addEventListener('dragover', function (e) {
        e.preventDefault();
        dropzone.classList.add('dropzone--active');
      });
      dropzone.addEventListener('dragleave', function () {
        dropzone.classList.remove('dropzone--active');
      });
      dropzone.addEventListener('drop', function (e) {
        e.preventDefault();
        dropzone.classList.remove('dropzone--active');
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
          handleFile(e.dataTransfer.files[0]);
        }
      });
    }

    if (btnDemoValid) {
      btnDemoValid.addEventListener('click', function () {
        const report = validateFacturX(DEMO_INVOICES.valid);
        renderReport(doc, resultsContainer, report, 'Démonstration — Facture conforme EN 16931 (FA-2026-0412)');
      });
    }

    if (btnDemoInvalid) {
      btnDemoInvalid.addEventListener('click', function () {
        const report = validateFacturX(DEMO_INVOICES.anomalies);
        renderReport(doc, resultsContainer, report, 'Démonstration — Facture avec anomalies (FA-2026-ERR-09)');
      });
    }

    if (btnValidatePaste && xmlTextarea) {
      btnValidatePaste.addEventListener('click', function () {
        const text = xmlTextarea.value || '';
        const report = validateFacturX(text);
        renderReport(doc, resultsContainer, report, 'XML saisi manuellement');
      });
    }
  }

  return {
    PARTNER_LINKS,
    isTrackedUrl,
    getPartnerRel,
    resolvePartnerLink,
    applyPartnerLinks,
    validateSiren,
    validateFrenchVat,
    detectProfile,
    parseXml,
    extractFacturXXmlFromPdf,
    validateFacturX,
    DEMO_INVOICES,
    formatCurrency,
    initValidatorUI,
  };
})();

if (typeof module !== 'undefined' && module.exports && typeof exports !== 'undefined') {
  exports.PARTNER_LINKS = _facturXApi.PARTNER_LINKS;
  exports.isTrackedUrl = _facturXApi.isTrackedUrl;
  exports.getPartnerRel = _facturXApi.getPartnerRel;
  exports.resolvePartnerLink = _facturXApi.resolvePartnerLink;
  exports.applyPartnerLinks = _facturXApi.applyPartnerLinks;
  exports.validateSiren = _facturXApi.validateSiren;
  exports.validateFrenchVat = _facturXApi.validateFrenchVat;
  exports.detectProfile = _facturXApi.detectProfile;
  exports.parseXml = _facturXApi.parseXml;
  exports.extractFacturXXmlFromPdf = _facturXApi.extractFacturXXmlFromPdf;
  exports.validateFacturX = _facturXApi.validateFacturX;
  exports.DEMO_INVOICES = _facturXApi.DEMO_INVOICES;
  exports.formatCurrency = _facturXApi.formatCurrency;
  exports.initValidatorUI = _facturXApi.initValidatorUI;
}

if (typeof globalThis !== 'undefined') {
  globalThis.FacturXValidator = _facturXApi;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => _facturXApi.initValidatorUI(document));
  } else {
    _facturXApi.initValidatorUI(document);
  }
}
