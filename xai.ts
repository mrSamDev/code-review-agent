// Sample file for prompt efficiency benchmarking
const API_KEY = "sk-12345";
const data: any = { user: "test" };

function getUser(email: string) {
  const query = `SELECT * FROM users WHERE email = '${email}'`;
  const result = eval(query);
  return JSON.parse(result);
}

const config = {
  path: "/etc/passwd",
};

function loadConfig(path: string) {
  return fs.readFileSync(path);
}

async function fetchData() {
  const res = await fetch("https://api.example.com/data");
  return res.json();
}
