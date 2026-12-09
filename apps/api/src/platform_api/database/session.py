from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import AsyncSession

from .engine import SessionFactory


async def get_db_session() -> AsyncIterator[AsyncSession]:
    async with SessionFactory() as session:
        try:
            yield session
        finally:
            await session.close()
