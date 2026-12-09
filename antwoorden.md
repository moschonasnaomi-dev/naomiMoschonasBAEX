## Open vragen (30 punten)

Beantwoord elke vraag in `antwoorden.md` in de root van je repository, in 150 à 250 woorden.

AI mag je gebruiken om te zoeken en bij te leren, maar het antwoord moet van jou zijn: controleer wat de AI beweert en vermeld minstens één echte bron met link. Een chatgesprek telt niet als bron. Bij een mening is er geen fout antwoord, maar wel een zwak antwoord: een mening zonder argumenten levert weinig op.

### Vraag 1: waar komt REST vandaan? (research en mening)

De term REST (Representational State Transfer) werd bedacht door Roy Thomas Fielding in het jaar 2000, in hoofdstuk 5 van zijn doctoraatsproefschrift Architectural Styles and the Design of Network-based Software Architectures (University of California, Irvine).

Drie architecturale beperkingen (constraints) van REST zijn:

Client-Server: De gebruikersinterface (client) en de dataopslag/logica (server) zijn strikt gescheiden. In mijn badgeapp zie je dit terug doordat de Express-backend enkel data via HTTP aanbiedt, volledig los van de Angular-frontend of testtools (zoals Insomnia).
Stateless: Elk request bevat alle informatie die de server nodig heeft om het te verwerken; de server houdt geen sessiestatus bij tussen requests. In mijn badgeapp stuur ik bij beveiligde endpoints telkens opnieuw het JWT mee in de Authorization: Bearer-header.
Uniform Interface: Resources worden op een consistente manier benaderd via duidelijke URI's en standaard HTTP-methodes (GET, POST, PUT, DELETE). In mijn badgeapp gebruik ik bijvoorbeeld /api/badgeowners om badgeowners op te halen, aan te maken of te wijzigen in JSON-formaat.

**Eigen mening:** In REST kan je makkelijker rechten per route en HTTP-methode afdwingen. Bij GraphQL is dat wat moeilijker en ingewikkelder. REST is ook duidelijker en heeft vaste endpoints. Het geeft je overzichtelijke CRUD-routes. Overfetching of underfetching is hier dan ook nauwelijks een probleem.
Wanneer GraphQL wel logisch is: Als er later meerdere verschillende clients bijkomen (bijv. een mobiele app, publieke integraties en dashboards) met sterk wisselende, diep geneste datavragen.

Bron: Fielding, R. T. (2000). Architectural Styles and the Design of Network-based Software Architectures (Hoofdstuk 5). https://ics.uci.edu/~fielding/pubs/dissertation/rest_arch_style.htm

### Vraag 2: methodes en statuscodes (feiten)

Volgens de HTTP-specificatie (RFC 9110) zijn GET, HEAD, OPTIONS en TRACE safe: ze lezen enkel gegevens en wijzigen de toestand op de server niet. De methodes GET, HEAD, OPTIONS, TRACE, PUT en DELETE zijn idempotent. POST en PATCH (RFC 5789) zijn standaard niet safe en niet idempotent.

Idempotent betekent dat hetzelfde request meerdere keren uitvoeren precies dezelfde eindtoestand op de server oplevert als één keer uitvoeren. Als in mijn badgeapp tweemaal DELETE /api/badgeowners/5 binnenkomt, verwijdert het eerste request de badgeowner en geeft de server 200 OK terug. Bij het tweede request bestaat ID 5 niet meer en volgt 404 Not Found. Toch blijft dit idempotent: de statuscode verschilt, maar de eindtoestand (de badgeowner is weg) blijft identiek.

Verschil 401 en 403:

401 Unauthorized: Authenticatie ontbreekt of is ongeldig; de server weet niet wie je bent (badgeapp: GET /api/badgeowners zonder of met een verlopen JWT).

403 Forbidden: Je bent geauthenticeerd, maar hebt onvoldoende rechten (badgeapp: rol SECURITY die een POST/DELETE probeert, of een CLIENT die een badgeowner van een ander bedrijf wil verwijderen).

Verschil 200, 201 en 204:

200 OK: Geslaagd met response body (badgeapp: GET /api/badgeowners of DELETE /api/badgeowners/:id met bevestigingsbericht).

201 Created: Nieuwe resource aangemaakt (badgeapp: POST /api/badgeowners).

204 No Content: Geslaagd zonder response body (standaard bij DELETE zonder body; in mijn badgeapp geeft DELETE bewust 200 met JSON terug en treedt 204 enkel op bij CORS preflight OPTIONS).

Bron: MDN Web Docs – HTTP request methods (https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Methods) & HTTP response status codes (https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status).

### Vraag 3: CORS (research en toepassing)

De CORS-fout treedt op in Angular omdat webbrowsers standaard de Same-Origin Policy afdwingen en via CORS (Cross-Origin Resource Sharing) controleren of de server expliciet toestemming geeft. Twee URL's hebben alleen dezelfde origin als het protocol, het domein én de poort identiek zijn. Omdat localhost:4200 en localhost:3000 een verschillende poort hebben, blokkeert de browser het request of het antwoord tenzij de server de juiste CORS-headers meestuurt. Insomnia is geen browser maar een API-client die deze browserbeveiliging niet toepast; daarom werkt het request daar wel.

Een preflight-request is een automatisch OPTIONS-request dat de browser vooraf naar de server stuurt om te controleren of het eigenlijke request is toegestaan. De browser doet dit bij elk request dat niet aan de voorwaarden van een simple request voldoet. Bij een PATCH-request met een Authorization-header triggeren zowel de methode (PATCH is geen simple method; enkel GET, HEAD en POST zijn dat) als de Authorization-header (geen CORS-safelisted header) een preflight.

Twee oplossingen tijdens ontwikkeling:

CORS-middleware op de backend configureren zodat http://localhost:4200 (en de nodige methodes/headers) wordt toegestaan.
Een development proxy in Angular instellen (proxy.conf.json), zodat API-calls via localhost:4200 worden doorgestuurd naar localhost:3000 en voor de browser same-origin lijken.

Als frontend en API later op exact dezelfde origin draaien, is er in productie geen sprake meer van cross-origin. Daarom kies ik voor de Angular development proxy: zo blijft de productie-API schoon en hoef je geen onnodige CORS-headers open te zetten.

Bron: MDN Web Docs – Cross-Origin Resource Sharing (CORS). https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS

### Vraag 4: waar bewaar je het token? (research)

OWASP raadt expliciet af om gevoelige sessiegegevens of authenticatietokens zoals een JWT op te slaan in localStorage (of sessionStorage). De reden hiervoor is dat localStorage volledig toegankelijk is voor alle JavaScript-code die op dezelfde origin (protocol, domein en poort) draait.

Dit maakt het token kwetsbaar voor diefstal bij een XSS-aanval (Cross-Site Scripting). Als een aanvaller erin slaagt kwaadaardige JavaScript te injecteren (bijvoorbeeld via een niet-gefilterd invoerveld of een gecompromitteerde externe library), kan dat script met localStorage.getItem('token') het JWT uitlezen en doorsturen naar een eigen server. Met dat gestolen token kan de aanvaller zich voordoen als de gebruiker.

Het veiligere alternatief is het token opslaan in een HttpOnly-cookie (gecombineerd met de Secure-flag zodat de cookie enkel over HTTPS wordt verstuurd). Een HttpOnly-cookie is onbereikbaar voor JavaScript (document.cookie), waardoor een XSS-aanval het token niet rechtstreeks kan stelen. De browser stuurt de cookie automatisch mee bij requests naar de server.

Dit brengt echter een nieuw risico met zich mee: CSRF (Cross-Site Request Forgery). Omdat de browser cookies automatisch meestuurt, kan een kwaadaardige website de browser van een ingelogde gebruiker ongemerkt een vervalst request naar jouw API laten uitvoeren. Dit dek je af door het SameSite-attribuut (Strict of Lax) in te stellen, bij voorkeur gecombineerd met anti-CSRF-tokens.

Bron: OWASP – HTML5 Security Cheat Sheet (https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html) & Cross-Site Request Forgery Prevention Cheat Sheet (https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).
