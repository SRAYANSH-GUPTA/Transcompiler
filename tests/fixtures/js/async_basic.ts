async function fetchData(url: string): Promise<string> {
  try {
    const response = await fetch(url);
    const data = await response.text();
    return data;
  } catch (err) {
    throw new Error(`Fetch failed: ${err}`);
  }
}
