import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { AxiosError } from 'axios';
import { firstValueFrom } from 'rxjs';

export interface WikipediaEnrichment {
  titre: string;
  resume: string | null;
  description: string | null;
  pageUrl: string;
  thumbnailUrl: string | null;
  imageUrl: string | null;
}

interface WikipediaPageSummaryResponse {
  type?: string;
  title?: string;
  displaytitle?: string;
  extract?: string;
  description?: string;

  content_urls?: {
    desktop?: {
      page?: string;
    };
    mobile?: {
      page?: string;
    };
  };

  thumbnail?: {
    source?: string;
    width?: number;
    height?: number;
  };

  originalimage?: {
    source?: string;
    width?: number;
    height?: number;
  };
}

@Injectable()
export class WikipediaService {
  private readonly logger = new Logger(WikipediaService.name);

  constructor(private readonly httpService: HttpService) {}

  /**
   * Enrichit un lieu � partir d'une r�f�rence Wikip�dia fiable
   * fournie par Geoapify.
   *
   * Exemple :
   * fr:Citadelle de Qu�bec
   *
   * Si aucune r�f�rence fiable n'est disponible, le service
   * retourne null.
   *
   * On �vite volontairement une recherche uniquement par nom
   * afin de ne pas associer un mauvais article � un lieu.
   */
  async enrichirDepuisReference(
    wikipediaReference?: string | null,
  ): Promise<WikipediaEnrichment | null> {
    const reference = wikipediaReference?.trim();

    if (!reference) {
      return null;
    }

    const referenceParse = this.parserReference(reference);

    if (!referenceParse) {
      this.logger.warn(`R�f�rence Wikip�dia invalide : ${reference}`);

      return null;
    }

    const { langue, titre } = referenceParse;

    const url =
      `https://${langue}.wikipedia.org/api/rest_v1/page/summary/` +
      encodeURIComponent(titre);

    try {
      const response = await firstValueFrom(
        this.httpService.get<WikipediaPageSummaryResponse>(url, {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'DecouverteQuebec/1.0 (projet universitaire)',
          },
          timeout: 10_000,
        }),
      );

      const data = response.data;

      if (!data?.title) {
        return null;
      }

      /**
       * On ignore les pages d'homonymie :
       * elles ne repr�sentent pas un lieu touristique
       * suffisamment pr�cis.
       */
      if (data.type?.toLowerCase().includes('disambiguation')) {
        this.logger.warn(`Page d'homonymie ignor�e : ${data.title}`);

        return null;
      }

      const extract = this.nettoyerTexte(data.extract);

      const descriptionCourte = this.nettoyerTexte(data.description);

      /**
       * L'extract Wikip�dia est notre contenu principal.
       * La description courte sert seulement de secours.
       */
      const description = extract ?? descriptionCourte;

      const resume = this.creerResumeCourt(description);

      const pageUrl =
        data.content_urls?.desktop?.page ??
        `https://${langue}.wikipedia.org/wiki/${encodeURIComponent(
          titre.replace(/ /g, '_'),
        )}`;

      return {
        titre: data.title,
        resume,
        description,
        pageUrl,
        thumbnailUrl: data.thumbnail?.source ?? null,
        imageUrl: data.originalimage?.source ?? data.thumbnail?.source ?? null,
      };
    } catch (error: unknown) {
      if (error instanceof AxiosError) {
        const statut = error.response?.status;

        /**
         * Une page Wikip�dia absente ne doit pas
         * faire �chouer tout l'import du lieu.
         */
        if (statut === 404) {
          this.logger.warn(`Article Wikip�dia introuvable : ${reference}`);

          return null;
        }

        this.logger.warn(
          `�chec Wikip�dia pour "${reference}" ` +
            `(HTTP ${statut ?? 'inconnu'}).`,
        );

        return null;
      }

      this.logger.warn(
        `�chec Wikip�dia pour "${reference}" : ${
          error instanceof Error ? error.message : String(error)
        }`,
      );

      return null;
    }
  }

  /**
   * Transforme :
   *
   * fr:Citadelle de Qu�bec
   *
   * en :
   *
   * {
   *   langue: "fr",
   *   titre: "Citadelle de Qu�bec"
   * }
   */
  private parserReference(reference: string): {
    langue: string;
    titre: string;
  } | null {
    const indexDeuxPoints = reference.indexOf(':');

    if (indexDeuxPoints <= 0) {
      return null;
    }

    const langue = reference.slice(0, indexDeuxPoints).trim().toLowerCase();

    const titre = reference.slice(indexDeuxPoints + 1).trim();

    if (!/^[a-z-]{2,12}$/.test(langue) || !titre) {
      return null;
    }

    return {
      langue,
      titre,
    };
  }

  /**
   * Nettoie les espaces et retours � la ligne provenant
   * �ventuellement de l'API.
   */
  private nettoyerTexte(valeur?: string | null): string | null {
    if (!valeur) {
      return null;
    }

    const texte = valeur.replace(/\s+/g, ' ').trim();

    return texte || null;
  }

  /**
   * Produit un r�sum� court destin� aux cartes et aper�us.
   */
  private creerResumeCourt(texte: string | null): string | null {
    if (!texte) {
      return null;
    }

    const longueurMax = 280;

    if (texte.length <= longueurMax) {
      return texte;
    }

    const debut = texte.slice(0, longueurMax + 1);

    /**
     * On privil�gie une fin de phrase naturelle.
     */
    const dernierePhrase = Math.max(
      debut.lastIndexOf('. '),
      debut.lastIndexOf('! '),
      debut.lastIndexOf('? '),
    );

    if (dernierePhrase >= 100) {
      return debut.slice(0, dernierePhrase + 1).trim();
    }

    /**
     * Sinon, on coupe au dernier espace afin de ne
     * pas couper un mot au milieu.
     */
    const dernierEspace = debut.lastIndexOf(' ');

    const position = dernierEspace > 0 ? dernierEspace : longueurMax;

    return `${debut.slice(0, position).trim()}�`;
  }
}
