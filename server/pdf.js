const PDFDocument = require('pdfkit');

function buildTournamentPdfBuffer({ tournament, matches, team, teamBoards }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40, size: 'A4' });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(20).fillColor('#8a6d1a').text(tournament?.name || 'MCA Grand Chess Championship 2026', { align: 'center' });
    doc.moveDown(0.3);
    doc.fontSize(11).fillColor('#444444').text('One Department. Two Sections. One Champion.', { align: 'center' });
    doc.moveDown(0.8);

    doc.fontSize(12).fillColor('#111111').text(`Tournament Status: ${(tournament?.status || 'setup').toUpperCase()}`);
    if (tournament?.champion_name) {
      doc.fontSize(12).fillColor('#8a6d1a').text(`Champion: ${tournament.champion_name} (Section ${tournament.champion_section}) [${tournament.champion_reg}]`);
    }
    if (tournament?.runner_up_name) {
      doc.fontSize(11).fillColor('#333333').text(`Runner-up: ${tournament.runner_up_name} (Section ${tournament.runner_up_section}) [${tournament.runner_up_reg}]`);
    }

    doc.moveDown(1);
    doc.fontSize(14).fillColor('#111111').text('Individual Knockout Matches');
    doc.moveDown(0.4);

    if (!matches.length) {
      doc.fontSize(10).fillColor('#666666').text('No knockout matches recorded yet.');
    } else {
      for (const m of matches) {
        const line = `[${m.round_label}] ${m.code} | ${m.wn} (${m.ws}) vs ${m.is_bye ? 'BYE' : `${m.bn} (${m.bs})`} | Status: ${m.status} | Result: ${m.proposed_result || '-'} | Winner: ${m.winner_name || '-'}`;
        doc.fontSize(9).fillColor('#222222').text(line);
      }
    }

    doc.moveDown(1);
    doc.fontSize(14).fillColor('#111111').text(`Team Championship (A vs B) — Status: ${(team?.status || 'setup').toUpperCase()}`);
    doc.fontSize(11).fillColor('#333333').text(`Section A Score: ${team?.a_score ?? 0}   |   Section B Score: ${team?.b_score ?? 0}${team?.winner_section ? `   |   Winner: Section ${team.winner_section}` : ''}`);
    doc.moveDown(0.4);

    if (!teamBoards.length) {
      doc.fontSize(10).fillColor('#666666').text('No team boards configured yet.');
    } else {
      for (const b of teamBoards) {
        const label = b.is_tiebreak ? 'TIEBREAK' : `Board ${b.board_no}`;
        doc.fontSize(9).fillColor('#222222').text(
          `${label}: ${b.a_name} (A) vs ${b.b_name} (B) | Status: ${b.status} | Result: ${b.result || '-'}`
        );
      }
    }

    doc.moveDown(1.2);
    doc.fontSize(8).fillColor('#777777').text(`Generated at ${new Date().toISOString()} — Verified Official Record`, { align: 'right' });
    doc.end();
  });
}

module.exports = { buildTournamentPdfBuffer };
