import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  const papers = await prisma.examPaper.findMany({
    select: { id: true, slug: true, title: true, year: true, session: true, shift: true, isPublished: true, totalMarks: true },
    orderBy: { createdAt: 'desc' },
  });
  console.log(JSON.stringify(papers, null, 2));
  const count = await prisma.examPaper.count();
  console.log(`\nTotal papers: ${count}`);
  const published = await prisma.examPaper.count({ where: { isPublished: true } });
  console.log(`Published papers: ${published}`);
  const unpublished = await prisma.examPaper.count({ where: { isPublished: false } });
  console.log(`Unpublished papers: ${unpublished}`);
}

main()
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
