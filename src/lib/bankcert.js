// Creates the security key pair for open banking (Enable Banking) on this PC.
// The private key never leaves the computer; only the public certificate is uploaded to Enable Banking.
const crypto = require('crypto');
const forge = require('node-forge');

function makeBankCertificate(name = 'YASH HQ') {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const privPem = privateKey.export({ type: 'pkcs1', format: 'pem' });
  const pubPem = publicKey.export({ type: 'pkcs1', format: 'pem' });
  const cert = forge.pki.createCertificate();
  cert.publicKey = forge.pki.publicKeyFromPem(pubPem);
  cert.serialNumber = '01' + crypto.randomBytes(8).toString('hex');
  cert.validity.notBefore = new Date(Date.now() - 60000);
  cert.validity.notAfter = new Date(Date.now() + 5 * 365 * 86400000);
  const attrs = [{ name: 'commonName', value: name }, { name: 'organizationName', value: 'Personal use' }, { name: 'countryName', value: 'GB' }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(forge.pki.privateKeyFromPem(privPem), forge.md.sha256.create());
  return { privateKey: privPem, certificate: forge.pki.certificateToPem(cert) };
}

module.exports = { makeBankCertificate };
