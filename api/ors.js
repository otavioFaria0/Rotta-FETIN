// Vercel Function: mantém a chave da OpenRouteService apenas no servidor.
module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: { message: "Método não permitido." } });
  }

  const apiKey = process.env.ORS_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: { message: "ORS_API_KEY não configurada no Vercel." } });
  }

  try {
    const resposta = await fetch("https://api.openrouteservice.org/v2/directions/driving-hgv/geojson", {
      method: "POST",
      headers: {
        Authorization: apiKey,
        "Content-Type": "application/json",
        Accept: "application/json, application/geo+json",
      },
      body: JSON.stringify(req.body || {}),
    });
    const conteudo = await resposta.text();
    res.status(resposta.status);
    res.setHeader("Content-Type", resposta.headers.get("content-type") || "application/json");
    return res.send(conteudo);
  } catch (erro) {
    console.error("Erro ao consultar a OpenRouteService:", erro);
    return res.status(502).json({ error: { message: "Não foi possível consultar o serviço de rotas." } });
  }
};
